/** 12345 → 1.2万 */
export function count(n: number | string | undefined | null): string {
  if (typeof n === 'string' && !/^\d+$/.test(n)) return n
  const v = Number(n ?? 0)
  if (!Number.isFinite(v) || v < 0) return '--'
  const f = (x: number) => (x >= 100 ? Math.floor(x).toString() : (Math.floor(x * 10) / 10).toString())
  return v >= 1e8 ? f(v / 1e8) + '亿' : v >= 1e4 ? f(v / 1e4) + '万' : String(v)
}
/** 秒 → 1:02:03；也接受 "12:34" 原样返回 */
export function duration(s: number | string | undefined): string {
  if (typeof s === 'string' && s.includes(':')) return s
  const t = Math.max(0, Math.floor(Number(s) || 0)), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, p = (x: number) => String(x).padStart(2, '0')
  return h ? `${h}:${p(m)}:${p(t % 60)}` : `${p(m)}:${p(t % 60)}`
}
const p2 = (x: number) => String(x).padStart(2, '0')
/** 秒级时间戳 → 刚刚 / 5分钟前 / 3小时前 / 昨天 12:30 / 12-01 / 2025-12-01 */
export function ago(sec: number | undefined, now = Date.now()): string {
  if (!sec) return ''
  const d = new Date(sec * 1000), diff = now / 1000 - sec, n = new Date(now)
  if (diff < 60) return '刚刚'
  if (diff < 3600) return `${Math.floor(diff / 60)}分钟前`
  if (diff < 86400 && d.getDate() === n.getDate()) return `${Math.floor(diff / 3600)}小时前`
  if (new Date(now - 86400e3).toDateString() === d.toDateString()) return `昨天 ${p2(d.getHours())}:${p2(d.getMinutes())}`
  return d.getFullYear() === n.getFullYear() ? `${p2(d.getMonth() + 1)}-${p2(d.getDate())}` : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
}
/** 完整时间 2026-12-23 18:05 */
export const dateTime = (sec: number) => { const d = new Date(sec * 1000); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}` }
/** 去掉搜索结果标题里的标签并还原实体 */
export const plain = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e as string]!)
/** hdslb 图片按需要的尺寸取 webp，w/h 是 CSS 像素 */
export function img(url: string | undefined | null, w?: number, h?: number): string {
  if (!url) return ''
  let u = url.startsWith('//') ? 'https:' + url : url.replace(/^http:/, 'https:')
  if (!/hdslb\.com\/bfs/.test(u) || /\.(gif|svg)$/i.test(u)) return u
  u = u.replace(/@[^/]*$/, '')
  if (!w) return u
  const k = Math.min(2, Math.max(1, devicePixelRatio))
  return `${u}@${Math.round(w * k)}w${h ? `_${Math.round(h * k)}h_1c` : ''}.webp`
}
