import { sampleTest as test } from './_sample'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import type { AddressInfo } from 'node:net'
import { expand, ExpiredError, fetchParallel, fetchRange, probe, Scoreboard } from '../src/renderer/features/player/cdn'
import { buildMpd, codecOrder, fitScreen, pickAudio, pickHdr, pickVideos, type Dash } from '../src/renderer/features/player/mpd'
;(globalThis as any).window = { bili: {} }

const FILE = new Uint8Array(1_500_000).map((_, i) => (i * 31 + (i >> 8)) & 255)
type Mode = 'fast' | 'slow' | 'stall' | 'dead' | 403 | 'cut'
/** 本地假镜像：按不同毛病返回同一个文件 */
async function mirror(mode: Mode) {
  const st = { hits: 0, froms: [] as number[] }
  const srv = http.createServer((q, r) => {
    st.hits++
    if (mode === 'dead') return
    if (mode === 403) { r.writeHead(403); return r.end() }
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(q.headers.range!)!.map(Number), body = FILE.subarray(a, b + 1)
    st.froms.push(a)
    r.writeHead(206, { 'content-length': body.length })
    if (mode === 'fast') return r.end(body)
    if (mode === 'cut') { r.write(body.subarray(0, 200_000)); return void setTimeout(() => r.destroy(), 50) }
    let p = 0; const step = mode === 'slow' ? 8_000 : 300_000
    const t = setInterval(() => { r.write(body.subarray(p, (p += step))); if (mode === 'stall' || p >= body.length) clearInterval(t) }, 40)
    q.on('close', () => clearInterval(t))
  })
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}/a.m4s`, st, close: () => { srv.closeAllConnections(); srv.close() } }
}
async function run(modes: Mode[], o: { ahead?: number; race?: boolean; get?: typeof fetchRange } = {}) {
  const ms = await Promise.all(modes.map(mirror)), board = new Scoreboard(), log: string[] = []
  // 让第一条看起来最好，保证先选它
  ms.forEach((m, i) => { board.stats[new URL(m.url).host] = { bps: 5e6 - i * 1e6, ttfb: 50, at: Date.now(), badUntil: 0 } })
  const t0 = performance.now()
  try { const r = await (o.get ?? fetchRange)({ urls: ms.map((m) => m.url), start: 1000, end: FILE.length - 1, board, ahead: () => o.ahead ?? 2, race: o.race ?? true, log: (s) => log.push(s) }); return { ok: Buffer.compare(Buffer.from(r.data), Buffer.from(FILE.subarray(1000))) === 0, ms: performance.now() - t0, host: r.host, urls: ms, board, log } }
  finally { ms.forEach((m) => m.close()) }
}
test('线路正常时只用一条', async () => { const r = await run(['fast', 'fast']); assert.ok(r.ok); assert.equal(r.urls[1].st.hits, 0) })
test('慢到跑不赢缓冲就换线，并从断点续传', async () => {
  const r = await run(['slow', 'fast']); assert.ok(r.ok, '数据必须完整'); assert.ok(r.ms < 3500, `${r.ms}`)
  assert.ok(r.urls[1].st.froms[0] > 1000, '应从已收到的位置接着下')
  assert.equal(r.board.rank(r.urls.map((u) => u.url))[0], r.urls[1].url, '下次应先选快的')
})
test('缓冲充足时慢一点也不折腾', async () => { const r = await run(['slow', 'fast'], { ahead: 60 }); assert.ok(r.ok); assert.equal(r.urls[1].st.hits, 0) })
test('中途停住会换线', async () => { const r = await run(['stall', 'fast']); assert.ok(r.ok); assert.ok(r.ms < 3000, `${r.ms}`) })
test('完全没响应会换线', async () => { const r = await run(['dead', 'fast']); assert.ok(r.ok); assert.ok(r.ms < 3000, `${r.ms}`) })
test('403、断流立即换下一条', async () => { const r = await run([403, 'cut', 'fast']); assert.ok(r.ok); assert.ok(r.ms < 1500, `${r.ms}`) })
test('全部 403 报过期', async () => { await assert.rejects(run([403, 403]), ExpiredError) })
test('取消后立刻停', async () => {
  const m = await mirror('slow'), c = new AbortController(); setTimeout(() => c.abort(), 100)
  await assert.rejects(fetchRange({ urls: [m.url], start: 0, end: 1e6, board: new Scoreboard(), ahead: () => 9, race: true, signal: c.signal }), { name: 'AbortError' }); m.close()
})
test('探测能排出快慢', async () => {
  const [a, b, c] = await Promise.all([mirror('slow'), mirror('fast'), mirror(403)]), board = new Scoreboard()
  await probe([a.url, b.url, c.url], board, { bytes: 200_000 }); a.close(); b.close(); c.close()
  assert.deepEqual(board.rank([a.url, b.url, c.url]), [b.url, a.url])
})
const par = { get: fetchParallel, ahead: 2 }
test('分段：多条连接同时下，拼起来完整', async () => { const r = await run(['fast'], par); assert.ok(r.ok); assert.ok(r.urls[0].st.hits >= 4, `${r.urls[0].st.hits}`) })
test('分段：慢线路靠多条连接提速', async () => { const one = await run(['slow'], { ahead: 60 }), many = await run(['slow'], par); assert.ok(one.ok && many.ok); assert.ok(many.ms < one.ms / 3, `${one.ms} → ${many.ms}`) })
test('分段：线路断流、卡死、拒绝时仍能补齐', async () => { for (const bad of ['cut', 'stall', 'dead', 403] as Mode[]) { const r = await run([bad, 'fast'], par); assert.ok(r.ok, String(bad)); assert.ok(r.ms < 6000, `${bad} ${r.ms}`) } })
test('连着两条都没响应，还会换第三条', async () => { const r = await run(['dead', 'dead', 'fast']); assert.ok(r.ok); assert.ok(r.ms < 6000, `${r.ms}`) })
test('分段：全部 403 报过期', async () => { await assert.rejects(run([403, 403], par), ExpiredError) })
test('分段：取消后名额全部归还', async () => {
  const m = await mirror('slow')
  for (let i = 0; i < 4; i++) { const c = new AbortController(); setTimeout(() => c.abort(), 60); await assert.rejects(fetchParallel({ urls: [m.url], start: 0, end: 1.4e6, board: new Scoreboard(), ahead: () => 0, race: true, signal: c.signal }), { name: 'AbortError' }) }
  m.close(); const r = await run(['fast'], par); assert.ok(r.ok); assert.ok(r.ms < 1500, `${r.ms}`)
})
test('自动档选 HDR：网速够、能解才选', () => {
  const d = dash('playurl-hdr-BV1tFZZBQE57'), bw = d.video.find((v) => v.id === 125)!.bandwidth
  assert.equal(pickHdr(d, () => true, bw * 2), 125); assert.equal(pickHdr(d, () => true, bw), 0); assert.equal(pickHdr(d, () => false, bw * 9), 0)
})
test('只给 upos 地址换主机', () => {
  const l = expand(['https://upos-hz-mirrorakam.akamaized.net/x/a.m4s?s=1', 'https://upos-sz-mirrorcosov.bilivideo.com/x/a.m4s?s=2'])
  assert.equal(l.length, 8); assert.ok(l.slice(2).every((u) => u.endsWith('/x/a.m4s?s=2')))
  assert.equal(expand(['https://a.mcdn.bilivideo.cn:4483/x.m4s']).length, 1)
})

const dash = (f: string) => { const d = JSON.parse(fs.readFileSync(`fixtures/player/${f}.json`, 'utf8')); return (d.data ?? d.result.video_info).dash as Dash }
test('清晰度与编码选择', () => {
  const d = dash('playurl-hdr-BV1tFZZBQE57'), all = () => true, order = codecOrder('auto', { hevc: true, avc: true, av1: true })
  assert.deepEqual(order, ['hevc', 'avc', 'av1'])
  assert.deepEqual(codecOrder('auto', { hevc: false, avc: true, av1: true }), ['avc', 'av1', 'hevc'])
  const auto = pickVideos(d, order, 0, all)
  assert.deepEqual(auto.map((v) => v.id), [120, 116, 80, 64, 32, 16]); assert.ok(auto.every((v) => /^hev/.test(v.codecs)))
  assert.deepEqual(pickVideos(d, order, 125, all).map((v) => v.id), [125])
  assert.ok(pickVideos(d, codecOrder('avc', { hevc: true, avc: true, av1: true }), 127, all)[0].codecs.startsWith('hev'))
  assert.equal(pickAudio(d, 'auto', all)!.id, 30280)
  const flac = pickAudio(dash('playurl-BV1vpWEzXEqA'), 'auto', all)!; assert.match(flac.codecs, /flac/i)
  const xml = buildMpd(d.duration, auto, d.audio![0]); assert.match(xml, /indexRange="\d+-\d+"/); assert.ok(!/&(?!amp;|lt;|quot;)/.test(xml))
})

test('弹幕解码', async () => {
  const { decodeSegment, matcher } = await import('../src/renderer/features/player/dm')
  const vi = (n: number) => { const o = []; do { o.push((n % 128) | (n >= 128 ? 128 : 0)); n = Math.floor(n / 128) } while (n); return o }
  const str = (f: number, s: string) => { const b = [...new TextEncoder().encode(s)]; return [...vi((f << 3) | 2), ...vi(b.length), ...b] }, num = (f: number, n: number) => [...vi(f << 3), ...vi(n)]
  const e = [...num(1, 2 ** 60), ...num(2, 40062), ...num(3, 5), ...num(4, 25), ...num(5, 16707842), ...str(6, 'deadbeef'), ...str(7, '测试弹幕'), ...num(9, 11), ...str(12, '1000000000000000001'), ...num(24, 60001), ...str(22, 'x')]
  const [d] = decodeSegment(new Uint8Array([0x0a, ...vi(e.length), ...e, ...str(5, 'skip')]))
  assert.deepEqual(d, { idStr: '1000000000000000001', progress: 40062, mode: 5, fontsize: 25, color: 16707842, midHash: 'deadbeef', content: '测试弹幕', weight: 11, pool: 0 })
  assert.throws(() => decodeSegment(new Uint8Array([0x0a, 50, 1])))
  const hit = matcher([{ id: 1, type: 0, filter: '前排' }, { id: 2, type: 1, filter: '/^\\d+$/' }, { id: 3, type: 2, filter: 'abc' }, { id: 4, type: 1, filter: '(' }])
  assert.ok(hit({ content: '前排留名', midHash: '' }) && hit({ content: '666', midHash: '' }) && hit({ content: 'x', midHash: 'abc' })); assert.ok(!hit({ content: '好看', midHash: 'z' }))
})
test('省电时自动档按屏幕封顶，同尺寸的高帧率保留', () => {
  const s = (id: number, width: number, height: number) => ({ id, width, height, bandwidth: id, codecs: 'avc1' })
  const l = [s(120, 3840, 2160), s(116, 1920, 1080), s(80, 1920, 1080), s(64, 1280, 720)], ids = (w: number, h: number, x = l) => fitScreen(x, w, h).map((v) => v.id)
  assert.deepEqual(ids(1920, 1080), [116, 80, 64])
  assert.deepEqual(ids(2880, 1800), [120, 116, 80, 64])
  assert.deepEqual(ids(3840, 2160), [120, 116, 80, 64])
  assert.deepEqual(ids(3840, 2160, l.slice(1)), [116, 80, 64])
})
