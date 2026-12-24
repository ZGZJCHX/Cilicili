import { session } from 'electron'
import type { ApiRequest, ApiResponse } from '@shared/ipc'
import { BRIDGE, READONLY, UA, emit, log } from './context'
import { bridgeGet } from './bridge'
import { parseBig as parse } from './json'
import { mixinKey, signWbi } from './wbi'

const ALLOWED = /(^|\.)(bilibili\.com|biligame\.com|hdslb\.com|bilivideo\.com|bilivideo\.cn|akamaized\.net|b23\.tv)$/
const SITE = 'https://www.bilibili.com'
const ses = () => session.defaultSession

export async function cookie(name: string) {
  return (await ses().cookies.get({ url: SITE, name }))[0]?.value ?? ''
}

// ---------- 设备标识：没有它接口会直接 412 ----------
let device: Promise<void> | null = null
export const ensureDevice = () => (device ??= (async () => {
  if (await cookie('buvid3')) return
  const r = await ses().fetch('https://api.bilibili.com/x/frontend/finger/spi', { headers: { 'user-agent': UA, referer: SITE + '/' } })
  const { data } = (await r.json()) as any
  const exp = Date.now() / 1000 + 400 * 86400
  for (const [name, value] of [['buvid3', data.b_3], ['buvid4', encodeURIComponent(data.b_4)], ['b_nut', String(Math.floor(Date.now() / 1000))]]) {
    await ses().cookies.set({ url: SITE, domain: '.bilibili.com', path: '/', name, value, expirationDate: exp })
  }
})().catch((e) => { device = null; log('device id failed', e) }))

// ---------- wbi 密钥，每 6 小时换 ----------
let wbi: { key: string; at: number } | null = null
let wbiLoading: Promise<string> | null = null
async function wbiKey(): Promise<string> {
  if (wbi && Date.now() - wbi.at < 6 * 3600e3) return wbi.key
  return (wbiLoading ??= (async () => {
    const r = await raw({ url: 'https://api.bilibili.com/x/web-interface/nav' })
    const img = (r.body as any)?.data?.wbi_img
    if (!img) throw new Error('拿不到 wbi 密钥')
    wbi = { key: mixinKey(img.img_url, img.sub_url), at: Date.now() }
    return wbi.key
  })().finally(() => { wbiLoading = null }))
}

const clean = (o?: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, typeof v === 'boolean' ? (v ? 'true' : 'false') : String(v)]))

// ---------- 并发上限：避免一次铺开几十个请求触发风控 ----------
let running = 0
const waiting: (() => void)[] = []
const acquire = () => (running < 12 ? (running++, Promise.resolve()) : new Promise<void>((r) => waiting.push(r)))
const release = () => { const n = waiting.shift(); if (n) n(); else running-- }

async function raw(req: ApiRequest): Promise<ApiResponse> {
  const u = new URL(req.url)
  if (!/^https?:$/.test(u.protocol) || !ALLOWED.test(u.hostname)) return { status: 0, body: null, error: '不允许的地址 ' + u.hostname }
  const method = req.method ?? 'GET'
  if (method !== 'GET' && READONLY) return { status: 200, body: { code: -9999, message: '测试模式：写操作已拦截', data: null } }
  const params = { ...Object.fromEntries(u.searchParams), ...clean(req.params) }
  const referer = req.referer ?? SITE + '/'
  const headers: Record<string, string> = { 'user-agent': UA, referer, ...(method !== 'GET' ? { origin: new URL(referer).origin } : {}), ...req.headers }
  let body: BodyInit | undefined
  if (method === 'POST') {
    const csrf = req.csrf === false ? '' : await cookie('bili_jct')
    const inBody = csrf && req.csrf !== 'query'
    if (csrf && (req.csrf === 'query' || req.csrf === 'both' || req.json !== undefined)) params.csrf = csrf
    if (req.multipart) {
      const fd = new FormData()
      for (const [k, v] of Object.entries(req.multipart)) typeof v === 'object' ? fd.append(k, new Blob([v.bytes], { type: v.type }), v.name) : fd.append(k, String(v))
      if (inBody) fd.append('csrf', csrf)
      // session.fetch 需要自己给出 boundary，借 Response 序列化
      const res = new Response(fd)
      headers['content-type'] = res.headers.get('content-type')!
      body = await res.arrayBuffer()
    } else if (req.json !== undefined) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(req.json)
    } else {
      headers['content-type'] = 'application/x-www-form-urlencoded'
      body = new URLSearchParams({ ...clean(req.form), ...(inBody ? { csrf, csrf_token: csrf } : {}) }).toString()
    }
  }
  const qs = req.wbi ? signWbi(params, await wbiKey()) : new URLSearchParams(params).toString()
  const url = u.origin + u.pathname + (qs ? '?' + qs : '')
  const as = req.as ?? 'json'
  if (BRIDGE && method === 'GET' && u.hostname.endsWith('bilibili.com')) {
    const r = await bridgeGet(url, as === 'bytes')
    return { status: r.status, body: as === 'bytes' ? r.bytes : as === 'text' ? r.text : parse(r.text!) }
  }
  const r = await ses().fetch(url, { method, headers, body, credentials: 'include', referrerPolicy: 'unsafe-url' /* 默认策略下，referer 带具体路径的跨站请求会被 Chromium 拦成 ERR_BLOCKED_BY_CLIENT */, signal: AbortSignal.timeout(req.timeout ?? 15000) })
  if (as === 'bytes') return { status: r.status, body: await r.arrayBuffer() }
  const text = await r.text()
  return { status: r.status, body: as === 'text' ? text : parse(text) }
}

/** 唯一的请求出口。永不抛错，网络失败写在 error 里。 */
export async function request(req: ApiRequest): Promise<ApiResponse> {
  await ensureDevice()
  await acquire()
  try {
    let r = await raw(req)
    // 密钥过期会报 -403，换新密钥重试一次
    if (req.wbi && (r.body as any)?.code === -403 && wbi) { wbi = null; r = await raw(req) }
    if ((r.body as any)?.code === -101 && new URL(req.url).pathname !== '/x/web-interface/nav') emit('auth:expired')
    return r
  } catch (e: any) {
    return { status: 0, body: null, error: e?.name === 'TimeoutError' ? '请求超时' : String(e?.message ?? e) }
  } finally { release() }
}
/** 主进程内部用：成功返回 data，失败抛错 */
export async function apiData<T = any>(req: ApiRequest): Promise<T> {
  const r = await request(req)
  const b = r.body as any
  if (r.error || !b) throw new Error(r.error ?? 'HTTP ' + r.status)
  if (b.code !== 0) throw Object.assign(new Error(b.message ?? 'code ' + b.code), { code: b.code })
  return b.data ?? b.result
}
export const resetWbi = () => { wbi = null }
