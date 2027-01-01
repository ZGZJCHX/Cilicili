/** 固定 UP 的推荐：计分和排位，都是纯函数 */
import type { Follow } from './follows'
/** 一条观看记录。progress 是秒，-1 = 看完 */
export interface Watch { mid: number; at: number; progress: number; duration: number }
export interface Sources { follows: Follow[]; pinned: number[]; /** 取不到的数据源不传，用其余的照算 */ history?: Watch[]; /** 按常访问名次排好的 mid */ visits?: number[]; /** mid → 最近一次发动态的时间 */ latest?: Record<number, number>; /** 秒 */ now: number }
export interface Recommend extends Follow { score: number; reason: string }

const DAY = 86400, YEAR = 365.25 * DAY, HALF = 14 * DAY, FRESH = 14 * DAY, SPECIAL = -10
const W = { watch: .5, visit: .22, years: .13, special: .08, fresh: .07 }
const clamp = (n: number) => Math.min(1, Math.max(0, n))

/** 看完的比例 */
export const completion = (w: Pick<Watch, 'progress' | 'duration'>) => (w.progress === -1 ? 1 : w.duration > 0 ? clamp(w.progress / w.duration) : 0)
/** 每过 14 天，分量减半 */
export const decay = (age: number) => .5 ** (Math.max(0, age) / HALF)

export function recommend({ follows, pinned, history = [], visits = [], latest = {}, now }: Sources): Recommend[] {
  const sum = new Map<number, { score: number; n: number }>(), known = new Set(follows.map((x) => x.mid)), out = new Set(pinned)
  for (const h of history) {
    const done = completion(h)
    if (!done || !known.has(h.mid)) continue
    const s = sum.get(h.mid) ?? { score: 0, n: 0 }
    s.score += done * decay(now - h.at); s.n++; sum.set(h.mid, s)
  }
  // 归一时算上已固定的，固定一位后其余的顺序不变
  const top = Math.max(0, ...[...sum.values()].map((s) => s.score)), place = new Map(visits.map((mid, i) => [mid, 1 - i / visits.length]))
  return follows.filter((x) => !out.has(x.mid)).map((x) => {
    const seen = sum.get(x.mid), age = x.mtime ? Math.max(0, now - x.mtime) : 0, years = Math.floor(age / YEAR)
    const parts: [number, string][] = [
      [seen ? W.watch * seen.score / top : 0, `最近看了 ${seen?.n} 个视频`],
      [W.visit * (place.get(x.mid) ?? 0), '常去 TA 的主页'],
      [W.years * clamp(age / YEAR / 5), years ? `关注 ${years} 年` : age > 30 * DAY ? `关注 ${Math.floor(age / 30 / DAY)} 个月` : '最近关注'],
      [x.groups.includes(SPECIAL) ? W.special : 0, '特别关注'],
      [latest[x.mid] ? W.fresh * clamp(1 - (now - latest[x.mid]) / FRESH) : 0, '最近有更新'],
    ]
    return { ...x, score: parts.reduce((n, p) => n + p[0], 0), reason: parts.reduce((a, b) => (b[0] > a[0] ? b : a))[1] }
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.rank - b.rank || a.mid - b.mid)
}

/** 还在的留在原位，空出来的位置由新来的补上 */
export function arrange<T extends { mid: number }>(prev: number[], next: T[]): T[] {
  const left = new Map(next.map((x) => [x.mid, x]))
  const slots = next.map((_, i) => { const x = left.get(prev[i]); if (x) left.delete(x.mid); return x })
  const rest = [...left.values()]
  return slots.map((x) => x ?? rest.shift()!)
}
