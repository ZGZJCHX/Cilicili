import { app, net, session } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { ApiRequest } from '@shared/ipc'
import type { Feature } from '../feature'
import { cookie, request } from '../api'
import { READONLY, UA, dataDir, emit, log, readJson, writeJson } from '../context'
import { UPLOAD_PAGE, UploadError, VIDEO_EXT, lineName, parseLines, parsePreupload, preuploadRequest, runUpload, slices, submitRequest, type Deps, type UploadRec, type UploadTask, type UposRequest, type UposResponse } from './_upload-core'

const REFUSED = '测试模式：不会上传文件'
const file = () => path.join(dataDir(), 'uploads.json')
let recs: UploadRec[] = []
/** 只存在于内存的实时进度 */
const live = new Map<string, { sent: number; samples: [number, number][] }>()
let running: { id: string; ctl: AbortController } | null = null

const doneBytes = (r: UploadRec) => (r.state === 'done' ? r.size : r.pre ? slices(r.size, r.pre.chunk).reduce((n, s) => n + (r.done.includes(s.index) ? s.end - s.start : 0), 0) : 0)
function view(r: UploadRec): UploadTask {
  const l = live.get(r.id), a = l?.samples[0], b = l?.samples.at(-1)
  const speed = r.state === 'uploading' && a && b && b[0] - a[0] > 400 ? Math.max(0, ((b[1] - a[1]) / (b[0] - a[0])) * 1000) : 0
  return { id: r.id, path: r.path, name: r.name, size: r.size, state: r.state, sent: l?.sent ?? doneBytes(r), speed, error: r.error, captcha: r.captcha, filename: r.filename, cid: r.cid, line: r.line && lineName(r.line) }
}
const list = () => recs.map(view)
let pushT: NodeJS.Timeout | null = null, saveT: NodeJS.Timeout | null = null
const push = () => { pushT ??= setTimeout(() => { pushT = null; emit('upload:changed', list()) }, 250) }
/** 还有没传完的：自动更新不能在这时重启 */
export const uploading = () => recs.some((r) => !['done', 'error', 'paused'].includes(r.state))
const flush = () => { if (saveT) clearTimeout(saveT); saveT = null; try { writeJson(file(), recs) } catch (e) { log('upload save failed', e as Error) } }
const save = () => { saveT ??= setTimeout(flush, 800); push() }

/** 向上传节点发请求，分片边发边报进度 */
function send(r: UposRequest): Promise<UposResponse> {
  if (READONLY) return Promise.reject(new UploadError(REFUSED, { fatal: true }))
  return new Promise((ok, bad) => {
    const q = net.request({ method: r.method, url: r.url, session: session.defaultSession, credentials: 'omit' })
    let poll: NodeJS.Timeout | undefined, timer: NodeJS.Timeout | undefined
    const end = () => { clearInterval(poll); clearTimeout(timer); r.signal.removeEventListener('abort', stop) }
    const fail = (e: unknown) => { end(); q.abort(); bad(e) }
    const stop = () => fail(r.signal.reason ?? new Error('aborted'))
    if (r.signal.aborted) return stop()
    r.signal.addEventListener('abort', stop)
    timer = setTimeout(() => fail(new Error('timeout')), r.timeout)
    for (const [k, v] of Object.entries({ 'User-Agent': UA, Origin: 'https://member.bilibili.com', Referer: 'https://member.bilibili.com/', ...r.headers })) q.setHeader(k, v)
    q.on('response', (res) => { const parts: Buffer[] = []; res.on('data', (c) => parts.push(c)); res.on('end', () => { end(); ok({ status: res.statusCode, text: Buffer.concat(parts).toString('utf8') }) }); res.on('error', fail as any) })
    q.on('error', fail)
    if (r.onSent) poll = setInterval(() => { const p = q.getUploadProgress(); if (p.started) r.onSent!(p.current) }, 250)
    q.end(r.body ? Buffer.from(r.body.buffer, r.body.byteOffset, r.body.byteLength) : undefined)
  })
}
/** 每条线路发 1KB 计时，用最快的；都不通就用第一条 */
let best: { line: string; at: number } | null = null
async function pickLine(): Promise<string> {
  if (best && Date.now() - best.at < 10 * 60e3) return best.line
  const { lines, post } = parseLines((await request({ url: 'https://member.bilibili.com/preupload', params: { r: 'probe' }, referer: UPLOAD_PAGE })).body)
  if (!lines.length) return ''
  const time = async (l: { query: string; probe: string }) => {
    const t = performance.now()
    const r = await session.defaultSession.fetch(l.probe, { method: post ? 'POST' : 'GET', body: post ? new Uint8Array(1024) : undefined, credentials: 'omit', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(4000) })
    if (!r.ok) throw new Error('HTTP ' + r.status)
    return { line: l.query, ms: performance.now() - t }
  }
  const got = (await Promise.allSettled(lines.map(time))).flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])).sort((a, b) => a.ms - b.ms)
  best = { line: got[0]?.line ?? lines[0].query, at: Date.now() }
  log('upload line', got.map((g) => `${lineName(g.line)} ${Math.round(g.ms)}ms`).join(' ') || 'probe failed')
  return best.line
}

const deps: Deps = {
  stat: async (p) => { const s = await fs.promises.stat(p); return { size: s.size, mtime: Math.floor(s.mtimeMs) } },
  read: async (p, start, end) => {
    const h = await fs.promises.open(p, 'r')
    try { const b = Buffer.alloc(end - start); let n = 0; while (n < b.length) { const { bytesRead } = await h.read(b, n, b.length - n, start + n); if (!bytesRead) break; n += bytesRead } return b.subarray(0, n) } finally { await h.close() }
  },
  prepare: async (rec) => {
    const line = await pickLine()
    const r = await request(preuploadRequest(rec.name, rec.size, line))
    if (r.error) throw new UploadError(r.error)
    return { pre: parsePreupload(r.status, r.body), line }
  },
  send, save,
  progress: (rec, sent) => {
    const l = live.get(rec.id) ?? { sent: 0, samples: [] }, now = Date.now()
    l.sent = sent
    if (!l.samples.length || now - l.samples.at(-1)![0] > 200) l.samples.push([now, sent])
    while (l.samples.length > 2 && now - l.samples[0][0] > 8000) l.samples.shift()
    live.set(rec.id, l); push()
  },
  sleep: (ms, signal) => new Promise((ok, bad) => {
    const stop = () => { clearTimeout(t); bad(signal.reason) }
    const t = setTimeout(() => { signal.removeEventListener('abort', stop); ok() }, ms)
    signal.addEventListener('abort', stop, { once: true })
  }),
}

/** 一次只传一个文件，文件内部多片并发 */
function pump() {
  if (running) return
  const rec = recs.find((r) => r.state === 'waiting')
  if (!rec) return
  if (READONLY) { rec.state = 'error'; rec.error = REFUSED; save(); return pump() }
  const ctl = new AbortController()
  running = { id: rec.id, ctl }
  runUpload(rec, deps, ctl.signal).catch((e) => {
    if (ctl.signal.aborted) { if (rec.state !== 'waiting') rec.state = 'paused'; return }
    rec.state = 'error'; rec.error = e instanceof Error ? e.message : String(e); rec.captcha = e instanceof UploadError && e.o.captcha
    log('upload failed', rec.name, e as Error)
  }).finally(() => { live.delete(rec.id); running = null; save(); pump() })
}
const find = (id: string) => recs.find((r) => r.id === id)
const stop = (id: string) => { if (running?.id === id) running.ctl.abort(new Error('paused')) }

export default {
  name: 'upload',
  setup({ handle }) {
    recs = readJson<UploadRec[]>(file()) ?? []
    // 上次没传完就退出的，回来后等用户点继续
    for (const r of recs) if (!['done', 'error', 'paused'].includes(r.state)) r.state = 'paused'
    app.on('before-quit', flush)
    handle('list', list)
    handle('add', (paths: string[]) => {
      const added = paths.map((p) => {
        const st = fs.statSync(p)
        if (!st.isFile() || !VIDEO_EXT.includes(path.extname(p).slice(1).toLowerCase())) throw new Error('不支持的视频格式：' + path.basename(p))
        return { id: randomUUID(), path: p, name: path.basename(p), size: st.size, mtime: Math.floor(st.mtimeMs), state: 'waiting', done: [] } as UploadRec
      })
      recs.push(...added); save(); pump()
      return added.map(view)
    })
    handle('pause', (id: string) => { const r = find(id); if (!r || r.state === 'done') return; r.state = 'paused'; stop(id); save() })
    handle('resume', (id: string) => { const r = find(id); if (!r || r.state === 'done') return; r.state = 'waiting'; r.error = undefined; r.captcha = undefined; save(); pump() })
    handle('remove', (ids: string[]) => { for (const id of ids) stop(id); recs = recs.filter((r) => !ids.includes(r.id)); save() })
    handle('submit', async (kind: 'add' | 'edit', body: object) => {
      const req: ApiRequest = submitRequest(kind, body, await cookie('bili_jct'))
      return request(req)
    })
  },
} satisfies Feature
