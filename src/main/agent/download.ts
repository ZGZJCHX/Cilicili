/** 下载视频：多连接直接写进指定文件夹，用 ffmpeg 无损合并 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { ExpiredError, Scoreboard, expand, fetchParallel } from '@/features/player/cdn'
import { SPECIAL, familyOf, urlsOf, type Dash, type DashStream, type Family } from '@/features/player/mpd'
import { A, choose, info, moreParts, partName, steady, vipHint, type Ctx, type Info, type Out, type Part } from './base'
import { lines, pickSub, srt, subtitleList } from './read'

export const QUALITY: Record<string, number> = { '8k': 127, dolby: 126, hdr: 125, '4k': 120, '1080p60': 116, '1080p+': 112, '1080p': 80, '720p': 64, '480p': 32, '360p': 16 }
const NAME: Record<number, string> = { 127: '8K', 126: '杜比视界', 125: 'HDR', 120: '4K', 116: '1080P60', 112: '1080P高码率', 80: '1080P', 74: '720P60', 64: '720P', 32: '480P', 16: '360P' }
const nameOf = (id: number) => NAME[id] ?? String(id)
const BASE: Family[] = ['avc', 'hevc', 'av1']

interface Play { dash?: Dash; durl?: { url: string; backup_url?: string[] | null; size: number }[]; quality?: number; preview: boolean }
async function play(c: Ctx, p: Part): Promise<Play> {
  const q = { cid: p.cid, qn: 127, fnval: 4048, fnver: 0, fourk: 1 }
  if (p.ep) {
    const r = await steady(c, () => c.api(A + '/pgc/player/web/v2/playurl', { ...q, ep_id: p.ep, drm_tech_type: 2 })), v = r.video_info
    if (!v?.dash && !v?.durl?.length) throw new Error('需要大会员或购买后才能下载')
    if (v.is_drm) throw new Error('这部影片有版权加密，不能下载')
    return { ...v, preview: r.play_check?.play_detail === 'PLAY_PREVIEW' || v.is_preview === 1 }
  }
  const v = await steady(c, () => c.api(A + '/x/player/wbi/playurl', { ...q, bvid: p.bvid }, { wbi: true }))
  if (v.is_drm) throw new Error('这个视频有版权加密，不能下载')
  return { ...v, preview: v.is_preview === 1 }
}
export async function qualities(c: Ctx, p: Part): Promise<{ key: string; name: string; codecs: string[]; size?: string }[]> {
  const v = await play(c, p)
  if (!v.dash) return [{ key: 'best', name: nameOf(v.quality ?? 0), codecs: ['avc'] }]
  const ids = [...new Set(v.dash.video.map((s) => s.id))].sort((a, b) => b - a)
  return ids.map((id) => ({ key: Object.keys(QUALITY).find((k) => QUALITY[k] === id) ?? String(id), name: nameOf(id), codecs: [...new Set(v.dash!.video.filter((s) => s.id === id).map(familyOf))] }))
}
/** best = 普通画面里最高的一档（不含 HDR、杜比、8K，要就明说）；其余是“最高不超过”。特殊档没有时退回 best */
export function pickStream(list: DashStream[], quality = 'best', codec?: Family): DashStream {
  const want = QUALITY[quality.toLowerCase()]
  if (quality !== 'best' && !want) throw new Error(`没有 "${quality}" 这个清晰度，可选 best、${Object.keys(QUALITY).join('、')}`)
  const exact = want && SPECIAL.has(want) ? list.filter((s) => s.id === want) : []
  let pool = exact
  if (!pool.length) {
    const normal = list.filter((s) => !SPECIAL.has(s.id)), base = normal.length ? normal : list
    const cap = want && !SPECIAL.has(want) ? base.filter((s) => s.id <= want) : base
    const use = cap.length ? cap : [base.reduce((a, b) => (b.id < a.id ? b : a))], top = Math.max(...use.map((s) => s.id))
    pool = base.filter((s) => s.id === top)
  }
  const order = codec ? [codec, ...BASE.filter((x) => x !== codec)] : BASE
  return order.map((f) => pool.find((s) => familyOf(s) === f)).find(Boolean) ?? pool[0]
}
export const pickAudio = (d: Dash): DashStream | undefined => [...(d.audio ?? [])].sort((a, b) => b.bandwidth - a.bandwidth)[0]

// ---------- 取文件 ----------
const board = new Scoreboard()
const cdnFetch: typeof fetch = (u, o) => fetch(u, { ...o, headers: { ...(o?.headers as Record<string, string>), referer: 'https://www.bilibili.com/', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36' } })
async function sizeOf(urls: string[], signal: AbortSignal): Promise<number> {
  let last = ''
  for (const u of urls) try {
    const r = await cdnFetch(u, { headers: { Range: 'bytes=0-0' }, signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]) })
    await r.body?.cancel()
    const n = Number(/\/(\d+)$/.exec(r.headers.get('content-range') ?? '')?.[1])
    if (n) return n
    last = 'HTTP ' + r.status
    if (r.status === 403) continue
  } catch (e: any) { if (signal.aborted) throw new Error('已取消'); last = e.message }
  if (last === 'HTTP 403') throw new ExpiredError()
  throw new Error('视频服务器连不上：' + last)
}
const CHUNK = 16 * 1024 * 1024
async function grab(c: Ctx, first: string[], file: string, renew: () => Promise<string[]>, on: (got: number, total: number) => void) {
  let urls = expand(first), renewing: Promise<void> | null = null
  const total = await sizeOf(board.rank(urls), c.signal).catch(async (e) => { if (!(e instanceof ExpiredError)) throw e; urls = expand(await renew()); return sizeOf(urls, c.signal) })
  const f = await fs.promises.open(file, 'w'), n = Math.ceil(total / CHUNK), stop = new AbortController(), signal = AbortSignal.any([c.signal, stop.signal])
  let next = 0, got = 0
  const worker = async () => {
    while (next < n) {
      const i = next++, start = i * CHUNK, end = Math.min(total, start + CHUNK) - 1
      for (let k = 0; ; k++) {
        let mine = 0
        try {
          const r = await fetchParallel({ urls, start, end, board, ahead: () => 30, race: true, signal, fetch: cdnFetch, log: (s) => c.log('download', s), onProgress: (_, b) => { mine += b; got += b; on(got, total) } })
          await f.write(new Uint8Array(r.data), 0, r.data.byteLength, start)
          got += r.data.byteLength - mine; on(got, total)
          break
        } catch (e) {
          got -= mine
          if (signal.aborted) throw new Error('已取消')
          if (k >= 4) throw e
          // 地址两小时过期；几个分块同时撞上时只换一次
          if (e instanceof ExpiredError || k >= 2) await (renewing ??= renew().then((u) => { urls = expand(u) }).finally(() => { renewing = null }))
          else await new Promise((r) => setTimeout(r, 1000 * (k + 1)))
          board.forgive()
        }
      }
    }
  }
  try { await Promise.all([worker(), worker()]) } catch (e) { stop.abort(); throw e } finally { await f.close() }
  const real = fs.statSync(file).size
  if (real !== total) throw new Error(`文件不完整：${real}/${total}`)
  return total
}

// ---------- 合并 ----------
let ff: string | null = null
export function ffmpeg(): string {
  if (ff && fs.existsSync(ff)) return ff
  const dirs = [path.dirname(process.execPath), ...(process.env.PATH ?? process.env.Path ?? '').split(path.delimiter), path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft/WinGet/Links')]
  const hit = dirs.filter(Boolean).map((d) => path.join(d.replace(/^"|"$/g, ''), 'ffmpeg.exe')).find((f) => fs.existsSync(f))
  if (!hit) throw new Error('没找到 ffmpeg，合并音画要用到它。装好（winget install Gyan.FFmpeg）后重开 Cilicili，或把 ffmpeg.exe 放到 Cilicili.exe 旁边')
  return (ff = hit)
}
const run = (args: string[], signal: AbortSignal) => new Promise<void>((ok, no) => {
  const p = spawn(ffmpeg(), ['-hide_banner', '-nostdin', '-v', 'error', '-y', ...args], { windowsHide: true, signal, stdio: ['ignore', 'ignore', 'pipe'] })
  let err = ''
  p.stderr.on('data', (d) => { err = (err + d).slice(-600) })
  p.on('error', (e) => no(signal.aborted ? new Error('已取消') : e)); p.on('close', (code) => (code === 0 ? ok() : no(new Error('ffmpeg 合并失败：' + err.trim()))))
})

// ---------- 批量 ----------
export interface DownloadArgs { targets: string[]; dir: string; quality?: string; codec?: Family; parts?: string; audio_only?: boolean; subtitles?: boolean }
interface Done { title: string; bvid?: string; part?: number; file?: string; existed?: boolean; quality?: string; codec?: string; bytes?: number; subtitle?: string; note?: string; error?: string }
const mb = (n: number) => (n / 1048576).toFixed(1) + ' MB'
export async function download(c: Ctx, a: DownloadArgs): Promise<Out> {
  if (!path.isAbsolute(a.dir)) throw new Error('dir 要写完整路径，例如 D:\\项目\\素材')
  if (a.quality && a.quality !== 'best' && !QUALITY[a.quality.toLowerCase()]) throw new Error(`没有 "${a.quality}" 这个清晰度，可选 best、${Object.keys(QUALITY).join('、')}`)
  ffmpeg()
  fs.mkdirSync(a.dir, { recursive: true })
  const jobs: { i: Info; p: Part; note: string }[] = [], done: Done[] = []
  for (const raw of a.targets) try { const i = await info(c, raw), got = choose(i, a.parts); for (const p of got) jobs.push({ i, p, note: moreParts(i, got) }) } catch (e) { if (c.signal.aborted) throw e; done.push({ title: raw, error: vipHint(e) }) }
  for (const [k, { i, p, note }] of jobs.entries()) {
    const title = i.title + (i.parts.length > 1 ? ` P${p.n} ${p.title}` : ''), tag = `[${k + 1}/${jobs.length}] ${title}`
    const d: Done = { title, bvid: p.bvid, part: i.parts.length > 1 ? p.n : undefined, note: note || undefined }
    done.push(d)
    try { await one(c, a, i, p, d, tag) } catch (e) { if (c.signal.aborted) throw new Error(`已取消。之前完成的 ${done.filter((x) => x.file).length} 个文件保留在 ${a.dir}`); d.error = vipHint(e); c.log('download failed', p.bvid, e) }
  }
  const good = done.filter((x) => x.file), bad = done.filter((x) => x.error)
  return { text: [`完成 ${good.length} 个${bad.length ? `，失败 ${bad.length} 个` : ''}。`, ...done.map((d) => d.error ? `✗ ${d.title}：${d.error}` : `✓ ${d.file}\n   ${[d.existed ? '已经存在，没有重新下载' : '', d.quality, d.codec, d.bytes && mb(d.bytes), d.subtitle && '字幕 ' + d.subtitle, d.note].filter(Boolean).join(' · ')}`)].join('\n'), data: done }
}
async function one(c: Ctx, a: DownloadArgs, i: Info, p: Part, d: Done, tag: string) {
  c.progress(`${tag} 取播放地址`)
  const v = await play(c, p), notes = [d.note]
  if (v.preview) throw new Error('账号只能看试看片段，没有下载')
  const vs = v.dash && !a.audio_only ? pickStream(v.dash.video, a.quality, a.codec) : undefined, as = v.dash ? pickAudio(v.dash) : undefined
  if (a.audio_only && !as) throw new Error(v.dash ? '这个视频没有声音' : '这个老视频的音画没有分开，不能只下声音')
  if (!v.dash && !v.durl?.length) throw new Error('没有拿到下载地址')
  if (!v.dash && v.durl!.length > 1) throw new Error('这个老视频是多段格式，暂不支持')
  const id = vs?.id ?? v.quality ?? 0, want = QUALITY[a.quality?.toLowerCase() ?? '']
  d.quality = a.audio_only ? '仅声音' : nameOf(id); d.codec = vs ? { avc: 'H.264', hevc: 'H.265', av1: 'AV1' }[familyOf(vs)] : a.audio_only ? 'AAC' : undefined
  if (vs && want && want !== id) notes.push(`没有${nameOf(want)}，给的是${nameOf(id)}`)
  if (vs && a.codec && familyOf(vs) !== a.codec) notes.push(`这一档没有 ${a.codec} 编码`)
  const base = path.join(a.dir, partName(i, p)), file = `${base} ${a.audio_only ? '音频.m4a' : nameOf(id) + (vs && familyOf(vs) !== 'avc' ? ' ' + familyOf(vs) : '') + '.mp4'}`
  if (fs.existsSync(file)) { d.existed = true; d.bytes = fs.statSync(file).size }
  else {
    const tmp = (x: string) => `${file}.${process.pid}.${x}.part`, V = tmp('v'), M = tmp('a'), O = tmp('out')
    const track = [{ got: 0, total: 0 }, { got: 0, total: 0 }], t0 = Date.now()
    const on = (n: 0 | 1) => (got: number, total: number) => { track[n] = { got, total }; const g = track[0].got + track[1].got, t = track[0].total + track[1].total; c.progress(`${tag} ${d.quality} ${mb(g)} / ${mb(t)}，${mb(g / Math.max(0.5, (Date.now() - t0) / 1000))}/s`) }
    const again = (pick: (d: Dash) => DashStream | undefined) => async () => { const s = pick((await play(c, p)).dash!); if (!s) throw new Error('重新取地址失败'); return urlsOf(s) }
    const same = (l: DashStream[], s: DashStream) => l.find((x) => x.id === s.id && x.codecs === s.codecs)
    try {
      if (v.dash) {
        await Promise.all([vs && grab(c, urlsOf(vs), V, again((x) => same(x.video, vs)), on(0)), as && grab(c, urlsOf(as), M, again((x) => same(x.audio ?? [], as)), on(1))])
        c.progress(`${tag} 合并音画`)
        await run([...(vs ? ['-i', V] : []), ...(as ? ['-i', M] : []), '-c', 'copy', ...(vs && familyOf(vs) === 'hevc' ? ['-tag:v', 'hvc1'] : []), '-strict', '-2', '-movflags', '+faststart', '-metadata', `title=${d.title}`, '-metadata', `comment=${i.url}`, '-f', 'mp4', O], c.signal)
      } else { const f = v.durl![0]; await grab(c, [f.url, ...(f.backup_url ?? [])].map((u) => u.replace(/^http:/, 'https:')), O, async () => { const n = (await play(c, p)).durl![0]; return [n.url, ...(n.backup_url ?? [])] }, on(0)) }
      fs.renameSync(O, file); d.bytes = fs.statSync(file).size
    } finally { for (const x of [V, M, O]) fs.rmSync(x, { force: true }) }
  }
  d.file = file
  if (a.subtitles) try {
    const s = pickSub(await subtitleList(c, p))
    if (s) { d.subtitle = `${base}.${s.lan}.srt`; fs.writeFileSync(d.subtitle, srt(await lines(c, s))) } else notes.push('没有字幕')
  } catch (e) { notes.push('字幕没取到：' + vipHint(e)) }
  d.note = notes.filter(Boolean).join('；') || undefined
}
