import { sampleTest as test } from './_sample'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { filenameOf, mergeBody, parseLines, parsePreupload, partUrl, preuploadRequest, runUpload, slices, submitRequest, uploadUrl, UploadError, type Deps, type UploadRec, type UposRequest } from '../src/main/features/_upload-core'
import { blank, buildAdd, buildEdit, cropRect, explain, fromView, unsupported, validate, type Form } from '../src/renderer/features/creator-upload/payload'
const read = (f: string) => JSON.parse(fs.readFileSync(new URL('../fixtures/' + f, import.meta.url), 'utf8'))

const PRE = { OK: 1, auth: 'AUTH', upos_uri: 'upos://ugcfx/n1.mp4', biz_id: '77', endpoint: '//a.bilivideo.com', endpoints: ['//a.bilivideo.com', '//b.bilivideo.com'], chunk_size: 10, threads: '3', timeout: 600, chunk_retry: 3, chunk_retry_delay: 1 }
function rig(size = 25, answer: (r: UposRequest, u: URL) => number = () => 200) {
  const bytes = Uint8Array.from({ length: size }, (_, i) => i), sent: { method: string; url: URL; headers: Record<string, string>; body?: Uint8Array }[] = []
  let prepared = 0
  const deps: Deps = {
    stat: async () => ({ size, mtime: 1 }), read: async (_p, a, b) => bytes.slice(a, b),
    prepare: async () => { prepared++; return { pre: parsePreupload(200, PRE), line: 'upcdn=txa' } },
    send: async (r) => { const url = new URL(r.url); const status = answer(r, url); sent.push({ method: r.method, url, headers: r.headers, body: r.body }); return { status, text: r.url.includes('?uploads') ? '{"OK":1,"upload_id":"U1"}' : r.method === 'POST' ? '{"OK":1}' : '' } },
    save() {}, progress() {}, sleep: async () => {},
  }
  const rec: UploadRec = { id: 'x', path: 'C:/a.mp4', name: 'a.mp4', size, mtime: 1, state: 'waiting', done: [] }
  return { deps, rec, sent, bytes, prepared: () => prepared, puts: () => sent.filter((s) => s.method === 'PUT') }
}

test('分片：末片取余，end 不含端点', () => {
  assert.deepEqual(slices(25, 10), [{ index: 0, start: 0, end: 10 }, { index: 1, start: 10, end: 20 }, { index: 2, start: 20, end: 25 }])
  assert.equal(slices(20, 10).length, 2); assert.equal(slices(0, 10).length, 0)
})
test('线路和 preupload 参数', () => {
  const l = parseLines(read('creator-upload/lines.json'))
  assert.equal(l.post, true); assert.equal(l.lines[0].probe, 'https://upos-cs-upcdntxa.bilivideo.com/OK')
  assert.deepEqual(preuploadRequest('a.mp4', 5, l.lines[1].query).params, { r: 'upos', profile: 'ugcfx/bup', ssl: 0, name: 'a.mp4', size: 5, version: '2.14.0.0', build: 2140000, webVersion: '2.14.0', probe_version: '20250923', upcdn: 'alia', zone: 'cs' })
  const p = parsePreupload(200, PRE)
  assert.deepEqual([p.bizId, p.threads, p.timeout, p.endpoints.length], [77, 3, 600000, 2])
  assert.equal(uploadUrl(p, 3), 'https://b.bilivideo.com/ugcfx/n1.mp4'); assert.equal(filenameOf(p.uri), 'n1')
  assert.throws(() => parsePreupload(406, { code: 601 }), (e: any) => e.o.captcha)
  assert.equal(partUrl(p, 'U1', { index: 2, start: 20, end: 25 }, 3, 25), 'https://a.bilivideo.com/ugcfx/n1.mp4?partNumber=3&uploadId=U1&chunk=2&chunks=3&size=5&start=20&end=25&total=25')
})
test('完整上传：初始化、每片内容、合片', async () => {
  const r = rig(); await runUpload(r.rec, r.deps, new AbortController().signal)
  assert.equal(r.rec.state, 'done'); assert.deepEqual([r.rec.filename, r.rec.cid], ['n1', 77])
  assert.equal(r.sent[0].url.search, '?uploads&output=json&profile=ugcfx%2Fbup&filesize=25&partsize=10&biz_id=77')
  const joined = r.puts().sort((a, b) => +a.url.searchParams.get('chunk')! - +b.url.searchParams.get('chunk')!).flatMap((p) => [...p.body!])
  assert.deepEqual(joined, [...r.bytes]); assert.ok(r.sent.every((s) => s.headers['X-Upos-Auth'] === 'AUTH'))
  const last = r.sent.at(-1)!
  assert.equal(new TextDecoder().decode(last.body), mergeBody(3)); assert.equal(last.url.searchParams.get('uploadId'), 'U1')
})
test('断点续传只传剩下的；凭据过期整文件重来', async () => {
  const r = rig(); Object.assign(r.rec, { pre: parsePreupload(200, PRE), uploadId: 'U0', done: [0, 2] })
  await runUpload(r.rec, r.deps, new AbortController().signal)
  assert.deepEqual(r.puts().map((p) => p.url.searchParams.get('chunk')), ['1']); assert.equal(r.prepared(), 0)
  const old = rig(25, (_r, u) => (u.searchParams.get('uploadId') === 'U0' ? 403 : 200)); Object.assign(old.rec, { pre: parsePreupload(200, PRE), uploadId: 'U0', done: [0] })
  await runUpload(old.rec, old.deps, new AbortController().signal)
  assert.equal(old.prepared(), 1); assert.equal(old.rec.state, 'done'); assert.equal(new Set(old.rec.done).size, 3)
})
test('失败重试会换节点，次数用完报错', async () => {
  const flaky = rig(5, (r, u) => (r.method === 'PUT' && u.host.startsWith('a.') ? 500 : 200)); await runUpload(flaky.rec, flaky.deps, new AbortController().signal)
  assert.deepEqual(flaky.puts().map((p) => p.url.host[0]), ['a', 'a', 'b'])
  const dead = rig(5, (r) => (r.method === 'PUT' ? 500 : 200))
  await assert.rejects(runUpload(dead.rec, dead.deps, new AbortController().signal), UploadError); assert.equal(dead.puts().length, 4)
})
test('暂停后保留已传分片，继续能传完', async () => {
  const ctl = new AbortController(), r = rig(100)
  const send = r.deps.send
  r.deps.send = async (q) => { if (q.method === 'PUT' && r.puts().length >= 4) ctl.abort(new Error('paused')); if (q.signal.aborted) throw new Error('aborted'); return send(q) }
  await assert.rejects(runUpload(r.rec, r.deps, ctl.signal), /paused/)
  const kept = r.rec.done.length; assert.ok(kept > 0 && kept < 10)
  r.deps.send = send; await runUpload(r.rec, r.deps, new AbortController().signal)
  assert.equal(r.rec.state, 'done'); assert.equal(new Set(r.rec.done).size, 10); assert.equal(r.puts().length, 10)
})

const done = [{ id: 't1', state: 'done', filename: 'n1', cid: 77 }]
const good = (): Form => ({ ...blank(), parts: [{ key: 'a', title: 'a', taskId: 't1' }], title: ' 标题 ', cover: { wide: 'https://i0/w.jpg', tall: 'https://i0/t.jpg' }, type: 1008, tags: ['游戏', '实况'], desc: '简介', statement: -1 })
test('校验逐项指到字段', () => {
  assert.deepEqual(Object.keys(validate(blank(), [])).sort(), ['cover', 'parts', 'statement', 'tags', 'title', 'type'])
  assert.deepEqual(validate(good(), done), {})
  assert.match(validate(good(), [{ id: 't1', state: 'uploading' }]).parts!, /还没传完/)
  assert.ok(validate({ ...good(), copyright: 2 }, done).source)
  assert.ok(validate({ ...good(), dtime: 1000 + 60 }, done, 1000).dtime); assert.equal(validate({ ...good(), dtime: 1000 + 600 }, done, 1000).dtime, undefined)
})
test('投稿请求', () => {
  const b = buildAdd(good(), done)
  assert.deepEqual(b.videos, [{ filename: 'n1', title: '标题', desc: '', cid: 77 }])
  assert.deepEqual([b.title, b.tag, b.tid, b.human_type2, b.copyright, b.no_reprint, b.recreate, b.creation_statement.id], ['标题', '游戏,实况', 21, 1008, 1, 1, -1, -1])
  assert.ok(!('dtime' in b) && !('source' in b)); assert.equal(b.up_close_danmu, false)
  const r = submitRequest('add', b, 'CSRF', 5)
  assert.equal(r.url, 'https://member.bilibili.com/x/vu/web/add/v3'); assert.equal(r.wbi, true); assert.equal((r.json as any).csrf, 'CSRF'); assert.deepEqual(r.params, { t: 5, web_location: '333.1024' })
})
test('编辑：没改的字段原样带回', () => {
  const v = read('creator-manage/archive_view.json').data, f = fromView(v), b: any = buildEdit(f, [], v), a = v.archive
  assert.equal(unsupported(v), null); assert.deepEqual(validate(f, []), {})
  assert.deepEqual([b.aid, b.copyright, b.tid, b.human_type2, b.tag, b.desc, b.no_reprint, b.desc_format_id], [a.aid, 3, a.tid, 1008, a.tag, a.desc, a.no_reprint, 9999])
  assert.deepEqual([b.videos[0].cid, b.videos[0].filename], [v.videos[0].cid, v.videos[0].filename]); assert.ok(!('up_close_danmu' in b))
  assert.equal(buildEdit({ ...f, copyright: 2, source: 'x' }, [], v).copyright, 2)
})
test('裁剪和错误说明', () => {
  assert.deepEqual(cropRect(1920, 1080, 4 / 3, { zoom: 1, cx: .5, cy: .5 }), { x: 240, y: 0, w: 1440, h: 1080 })
  assert.deepEqual(cropRect(1000, 1000, 16 / 9, { zoom: 2, cx: 0, cy: 1 }), { x: 0, y: 1000 - 281.25, w: 500, h: 281.25 })
  assert.match(explain(200, { code: 601 }).text, /验证码/); assert.match(explain(0, null, '请求超时').text, /稿件列表/)
})
