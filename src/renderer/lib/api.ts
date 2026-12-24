import type { ApiRequest } from '@shared/ipc'
export class ApiError extends Error {
  constructor(public code: number, message: string) { super(message) }
  get needLogin() { return this.code === -101 }
  /** 风控：稍后再试，别自动重试 */
  get blocked() { return this.code === -352 || this.code === -412 || this.code === 412 }
}
const HUMAN: Record<number, string> = { [-101]: '需要登录', [-352]: '操作太频繁，B 站暂时拦截了请求', [-412]: '操作太频繁，B 站暂时拦截了请求', 412: '操作太频繁，B 站暂时拦截了请求', [-404]: '内容不存在或已被删除', [-403]: '没有权限查看', [-111]: '登录状态校验失败，请重新登录', [-9999]: '测试模式：写操作已拦截' }
type Opt = Omit<ApiRequest, 'url' | 'params' | 'form' | 'method'>
async function send<T>(req: ApiRequest): Promise<T> {
  const r = await window.bili.request(req)
  if (r.error) throw new ApiError(0, r.error)
  if (req.as && req.as !== 'json') { if (r.status >= 400) throw new ApiError(r.status, 'HTTP ' + r.status); return r.body as T }
  const b = r.body as any
  if (!b) throw new ApiError(r.status, HUMAN[r.status] ?? `服务器返回异常（${r.status}）`)
  const code = b.code ?? b.errno ?? 0
  if (code !== 0) throw new ApiError(code, HUMAN[code] ?? b.message ?? b.msg ?? `错误 ${code}`)
  return (b.data ?? b.result ?? null) as T
}
/** 成功直接返回 data（或 result）；失败抛 ApiError，message 可以直接给用户看 */
export const api = {
  get: <T = any>(url: string, params?: Record<string, unknown>, opt?: Opt) => send<T>({ url, params, ...opt }),
  /** 表单 POST，自动带 csrf。需要 JSON 时用 opt.json */
  post: <T = any>(url: string, form?: Record<string, unknown>, opt?: Opt & { params?: Record<string, unknown> }) => send<T>({ url, method: 'POST', form, ...opt }),
}
export const A = 'https://api.bilibili.com'
export const M = 'https://member.bilibili.com'
