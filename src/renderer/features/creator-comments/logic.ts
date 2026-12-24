/** 纯函数：判断"还没回复"、合并多个类型的分页 */

export interface Judged { rpid: string; mid: number; parent: string; rcount: number; sent?: unknown[] }

/**
 * 我有没有回复过：true 回复过，false 没回复，null 判断不了。
 * complete = 列表按时间从新到旧、没有关键词和时间过滤：回复一定比原评论新，所以我的回复肯定已经加载到了。
 */
export function repliedState(c: Judged, mine: ReadonlySet<string>, complete: boolean): boolean | null {
  if (c.sent?.length || mine.has(c.rpid)) return true
  if (complete) return false
  // 根评论一条回复都没有，才能肯定没回复过
  return c.parent === '0' && c.rcount === 0 ? false : null
}

/** 我自己发的回复指向了哪些评论 */
export const repliedByMe = (list: Judged[], me: number) => new Set(list.filter((c) => c.mid === me && c.parent !== '0').map((c) => c.parent))

export interface Source<T> { items: T[]; more: boolean }
/**
 * 多个按 key 从大到小分页的列表合成一个。还有下一页的列表，最后一项以下的内容顺序未定，先不显示。
 * next = 该去取下一页的来源下标（边界最高的那个）。
 */
export function mergeSorted<T>(sources: Source<T>[], key: (t: T) => number): { list: T[]; next: number } {
  let floor = -Infinity, next = -1
  sources.forEach((s, i) => {
    if (!s.more) return
    const last = s.items.length ? key(s.items[s.items.length - 1]) : Infinity
    if (last > floor || next < 0) { floor = last; next = i }
  })
  const list = sources.flatMap((s) => s.items).filter((t) => key(t) >= floor).sort((a, b) => key(b) - key(a))
  return { list, next }
}
