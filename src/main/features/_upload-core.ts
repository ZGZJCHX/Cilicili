/** 视频上传（经典 upos 链路）的纯逻辑：切片、地址、重试、续传、提交请求。不碰 Electron，单测直接跑。 */
import type { ApiRequest } from '@shared/ipc'

export const PROFILE = 'ugcfx/bup'
export const VIDEO_EXT = ['mp4', 'mkv', 'mov', 'm4v', 'flv', 'avi', 'wmv', 'webm', 'mpg', 'mpeg', 'mpeg4', 'ts', 'rm', 'rmvb']
export const UPLOAD_PAGE = 'https://member.bilibili.com/platform/upload/video/frame'
const M = 'https://member.bilibili.com'

export type UploadState = 'waiting' | 'preparing' | 'uploading' | 'merging' | 'paused' | 'done' | 'error'
/** 界面看到的任务。不含上传凭据 */
export interface UploadTask {
  id: string; path: string; name: string; size: number
  state: UploadState; sent: number
  /** 字节/秒 */
  speed: number
  error?: string
  /** B 站要求验证码，只能去官方页 */
  captcha?: boolean
  /** 传完后有值：提交稿件时用 */
  filename?: string; cid?: number
  line?: string
}
export interface Pre { auth: string; uri: string; bizId: number; endpoints: string[]; chunk: number; threads: number; timeout: number; retry: number; retryDelay: number }
/** 落盘的记录，重启后靠它续传 */
export interface UploadRec {
  id: string; path: string; name: string; size: number; mtime: number
  state: UploadState; error?: string; captcha?: boolean
  pre?: Pre; uploadId?: string; done: number[]; line?: string
  filename?: string; cid?: number
}
export class UploadError extends Error { constructor(message: string, public o: { status?: number; captcha?: boolean; fatal?: boolean } = {}) { super(message) } }

export interface Slice { index: number; start: number; end: number }
export function slices(total: number, chunk: number): Slice[] {
  if (!(total > 0) || !(chunk > 0)) return []
  return Array.from({ length: Math.ceil(total / chunk) }, (_, index) => ({ index, start: index * chunk, end: Math.min(total, (index + 1) * chunk) }))
}
/** upos://bucket/n123.mp4 → n123 */
export const filenameOf = (uri: string) => uri.split('/').pop()!.replace(/\.[^.]*$/, '')
export const uploadUrl = (pre: Pre, attempt = 0) => pre.uri.replace(/^upos:\/\//, 'https:' + pre.endpoints[attempt % pre.endpoints.length] + '/')
const qs = (o: Record<string, string | number>) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString()

export interface Line { query: string; probe: string }
export function parseLines(b: any): { lines: Line[]; post: boolean } {
  return { lines: (b?.lines ?? []).filter((l: any) => l.os === 'upos' && l.query).map((l: any) => ({ query: l.query, probe: String(l.probe_url ?? '').replace(/^\/\//, 'https://') })), post: !!b?.probe?.post }
}
export const lineName = (query: string) => new URLSearchParams(query).get('upcdn') ?? ''

export const preuploadRequest = (name: string, size: number, line: string): ApiRequest => ({
  url: M + '/preupload', referer: UPLOAD_PAGE, timeout: 30000,
  params: { r: 'upos', profile: PROFILE, ssl: 0, name, size, version: '2.14.0.0', build: 2140000, webVersion: '2.14.0', ...Object.fromEntries(new URLSearchParams(line)) },
})
export function parsePreupload(status: number, b: any): Pre {
  if (b?.code === 601 || b?.code === 602) throw new UploadError('B 站要求先通过验证码才能上传', { captcha: true, fatal: true })
  if (status === 406 || b?.code === 406) throw new UploadError('上传太频繁，B 站让你过一会儿再试', { fatal: true })
  if (!b?.upos_uri || !b.auth) throw new UploadError(b?.message || `B 站没有给出上传地址（${status}）`, { status, fatal: true })
  const endpoints = [...new Set<string>([b.endpoint, ...(b.endpoints ?? [])].filter(Boolean))].map((e) => '//' + e.replace(/^(https?:)?\/\//, ''))
  return { auth: b.auth, uri: b.upos_uri, bizId: Number(b.biz_id), endpoints, chunk: Number(b.chunk_size) || 4 << 20, threads: Math.min(8, Number(b.threads) || 3), timeout: (Number(b.timeout) || 600) * 1000, retry: Number(b.chunk_retry) || 10, retryDelay: (Number(b.chunk_retry_delay) || 3) * 1000 }
}

/** 一次对上传节点的请求 */
export interface UposRequest { method: 'POST' | 'PUT'; url: string; headers: Record<string, string>; body?: Uint8Array; timeout: number; signal: AbortSignal; onSent?(bytes: number): void }
export interface UposResponse { status: number; text: string }

export const initUrl = (pre: Pre, size: number, attempt = 0) => `${uploadUrl(pre, attempt)}?uploads&output=json&${qs({ profile: PROFILE, filesize: size, partsize: pre.chunk, biz_id: pre.bizId })}`
export const partUrl = (pre: Pre, uploadId: string, s: Slice, chunks: number, total: number, attempt = 0) =>
  `${uploadUrl(pre, attempt)}?${qs({ partNumber: s.index + 1, uploadId, chunk: s.index, chunks, size: s.end - s.start, start: s.start, end: s.end, total })}`
export const mergeUrl = (pre: Pre, uploadId: string, name: string, attempt = 0) => `${uploadUrl(pre, attempt)}?${qs({ output: 'json', name, profile: PROFILE, uploadId, biz_id: pre.bizId })}`
export const mergeBody = (chunks: number) => JSON.stringify({ parts: Array.from({ length: chunks }, (_, i) => ({ partNumber: i + 1, eTag: 'etag' })) })

export interface Deps {
  stat(path: string): Promise<{ size: number; mtime: number }>
  read(path: string, start: number, end: number): Promise<Uint8Array>
  /** 选线路并换取上传地址 */
  prepare(rec: UploadRec): Promise<{ pre: Pre; line: string }>
  send(r: UposRequest): Promise<UposResponse>
  /** 状态或已完成分片变了，需要落盘 */
  save(rec: UploadRec): void
  /** 正在路上的字节 */
  progress(rec: UploadRec, sent: number): void
  sleep(ms: number, signal: AbortSignal): Promise<void>
}
const stopped = (s: AbortSignal) => { if (s.aborted) throw s.reason ?? new Error('aborted') }
const reset = (rec: UploadRec) => { rec.pre = undefined; rec.uploadId = undefined; rec.done = []; rec.filename = undefined; rec.cid = undefined }

/** 从当前进度一直传到合片完成。暂停 = abort signal；再次调用会跳过已传完的分片 */
export async function runUpload(rec: UploadRec, d: Deps, signal: AbortSignal, fresh = false): Promise<void> {
  const st = await d.stat(rec.path).catch(() => { throw new UploadError('找不到这个文件，可能被移动或删除了', { fatal: true }) })
  if (st.size !== rec.size || st.mtime !== rec.mtime) { reset(rec); rec.size = st.size; rec.mtime = st.mtime }
  if (!rec.size) throw new UploadError('这是个空文件', { fatal: true })
  const resumed = !!rec.uploadId
  rec.error = undefined; rec.captcha = undefined
  if (!rec.pre || !rec.uploadId) {
    rec.state = 'preparing'; d.save(rec)
    const p = await d.prepare(rec)
    stopped(signal)
    const text = await retry(d, signal, p.pre, (n) => d.send({ method: 'POST', url: initUrl(p.pre, rec.size, n), headers: { 'X-Upos-Auth': p.pre.auth }, timeout: 30000, signal }))
    const id = json(text)?.upload_id
    if (!id) throw new UploadError('上传节点没有响应，稍后再试')
    rec.pre = p.pre; rec.line = p.line; rec.uploadId = id; rec.done = []
  }
  const pre = rec.pre!, uploadId = rec.uploadId!, all = slices(rec.size, pre.chunk), have = new Set(rec.done)
  rec.state = 'uploading'; d.save(rec)
  let base = all.reduce((n, s) => n + (have.has(s.index) ? s.end - s.start : 0), 0)
  const flying = new Map<number, number>()
  const report = () => d.progress(rec, base + [...flying.values()].reduce((a, b) => a + b, 0))
  report()
  // 一片失败就停下其余的，避免报错后后台还在传
  const inner = new AbortController(), both = AbortSignal.any([signal, inner.signal])
  const queue = all.filter((s) => !have.has(s.index))
  const worker = async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      stopped(both)
      const cur = s, body = await d.read(rec.path, cur.start, cur.end)
      if (body.length !== cur.end - cur.start) throw new UploadError('文件在上传过程中变了，请重新上传', { fatal: true })
      await retry(d, both, pre, (n) => { flying.set(cur.index, 0); return d.send({ method: 'PUT', url: partUrl(pre, uploadId, cur, all.length, rec.size, n), headers: { 'X-Upos-Auth': pre.auth, 'Content-Type': 'application/octet-stream' }, body, timeout: pre.timeout, signal: both, onSent: (b) => { flying.set(cur.index, Math.min(b, body.length)); report() } }) })
      flying.delete(cur.index); base += body.length
      rec.done.push(cur.index); d.save(rec); report()
    }
  }
  try { await Promise.all(Array.from({ length: Math.min(pre.threads, queue.length) }, () => worker().catch((e) => { inner.abort(e); throw e }))) }
  catch (e) {
    stopped(signal)
    // 续传时凭据过期：整个文件重来一次
    if (resumed && !fresh && e instanceof UploadError && (e.o.status === 401 || e.o.status === 403)) { reset(rec); return runUpload(rec, d, signal, true) }
    throw e
  }
  rec.state = 'merging'; d.save(rec)
  const r = json(await retry(d, signal, pre, (n) => d.send({ method: 'POST', url: mergeUrl(pre, uploadId, rec.name, n), headers: { 'X-Upos-Auth': pre.auth, 'Content-Type': 'application/json; charset=UTF-8' }, body: new TextEncoder().encode(mergeBody(all.length)), timeout: 60000, signal })))
  if (r?.OK !== 1) throw new UploadError('视频传完了，但 B 站合并失败，点重试再合并一次')
  rec.filename = filenameOf(pre.uri); rec.cid = pre.bizId; rec.state = 'done'; d.save(rec)
}
const json = (t: string) => { try { return JSON.parse(t) } catch { return null } }
/** 失败按服务端给的次数重试，每两次换一个节点 */
async function retry(d: Deps, signal: AbortSignal, pre: Pre, go: (attempt: number) => Promise<UposResponse>): Promise<string> {
  let last: unknown
  for (let n = 0; n <= pre.retry; n++) {
    stopped(signal)
    if (n) await d.sleep(pre.retryDelay, signal)
    try {
      const r = await go(Math.floor(n / 2))
      if (r.status >= 200 && r.status < 300) return r.text
      last = new UploadError(`上传节点返回 ${r.status}`, { status: r.status })
      if (r.status === 401 || r.status === 403) break
    } catch (e) { stopped(signal); last = e }
  }
  throw last instanceof UploadError ? last : new UploadError('网络中断，稍后点继续')
}

/** 投稿 / 编辑的最终请求。csrf 查询串由请求层补，正文里的在这里放 */
export function submitRequest(kind: 'add' | 'edit', body: object, csrf: string, now = Date.now()): ApiRequest {
  return { url: M + (kind === 'add' ? '/x/vu/web/add/v3' : '/x/vu/web/edit'), method: 'POST', params: { t: now, ...(kind === 'add' ? { web_location: '333.1024' } : {}) }, json: { ...body, csrf }, wbi: kind === 'add', referer: UPLOAD_PAGE, timeout: 60000 }
}
