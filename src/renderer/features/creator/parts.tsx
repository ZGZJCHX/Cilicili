import type { ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { ErrorState, Skeleton, Tip, cx } from '@/ui'
import { change, num, type Metric, type StatNum } from './data'
import s from './creator.module.css'

/** 变化：箭头加正负号，颜色只是辅助。down = 越低越好 */
export function Delta({ now, last, down }: { now: number; last: number; down?: boolean }) {
  const c = change(now, last)
  return <Diff dir={c.dir} good={down ? c.dir < 0 : c.dir > 0}>{c.text}</Diff>
}
export function Diff({ dir, good, children }: { dir: -1 | 0 | 1; good: boolean; children: ReactNode }) {
  return <span className={cx(s.delta, 'num')} data-good={dir ? good : undefined}>{dir > 0 ? <ArrowUp size={14} aria-label="上升" /> : dir < 0 ? <ArrowDown size={14} aria-label="下降" /> : null}{children}</span>
}
/** 指标格。给了 onClick 就是切换图表的按钮；value 为 null 写"还没出"（或 none）；tip 是悬停补充 */
export function Tile({ name, value, on, onClick, big, tip, none = '还没出', children }: { name: string; value: string | null; on?: boolean; onClick?(): void; big?: boolean; tip?: string; none?: string; children?: ReactNode }) {
  const body = <><span className={s.tname}>{name}</span><b className={cx(s.tval, 'num')} data-none={value === null || undefined}>{value ?? none}</b><span className={s.tsub}>{children}</span></>
  const tile = onClick ? <button type="button" className={s.tile} data-big={big || undefined} aria-pressed={!!on} onClick={onClick}>{body}</button> : <div className={s.tile} data-big={big || undefined}>{body}</div>
  return tip ? <Tip text={tip}>{tile}</Tip> : tile
}
/** 所选时间段的新增，两行：第一行三个主指标，第二行其余。before 是对比的那一段，不给就不比 */
export function Metrics({ q, main, rest, names, before, on, onPick, tip, none }: { q: { data?: StatNum; error: unknown; isPlaceholderData?: boolean; refetch(): unknown }; main: Metric[]; rest: Metric[]; names(m: Metric): string; before?: string; on: Metric; onPick(m: Metric): void; tip?(m: Metric): string | undefined; /** 接口不提供的指标 */ none?(m: Metric): string | undefined }) {
  const d = q.data
  if (q.error && !d) return <ErrorState small error={q.error} onRetry={() => q.refetch()} />
  // 前一段全是 0（刚开始投稿），逐项写"比 0 多"没有意义，结论里说一次就够
  const cmp = before && d && [...main, ...rest].some((k) => d[`${k}_last`])
  const row = (l: Metric[], big: boolean) => l.map((k) => { const no = none?.(k); return d ? <Tile key={k} big={big} name={names(k)} value={no ? null : d[k] === undefined ? null : big ? d[k].toLocaleString('zh-CN') : num(d[k])} on={on === k} onClick={() => onPick(k)} tip={tip?.(k)} none={no}>{!no && (cmp && <><span>较{before}</span><Delta now={d[k]} last={d[`${k}_last`]} /></>)}</Tile> : <Skeleton key={k} h={big ? 88 : 70} style={{ borderRadius: 'var(--r-md)' }} /> })
  return <div className={s.metrics} data-stale={q.isPlaceholderData || undefined}><div>{row(main, true)}</div><div>{row(rest, false)}</div></div>
}
/** 图上方的一句结论，note 是次要说明 */
export const Read = ({ children, note }: { children: ReactNode; note?: ReactNode }) => <p className={s.read}>{children}{note && <small>{note}</small>}</p>
export function Panel({ title, sub, side, className, children }: { title?: ReactNode; sub?: ReactNode; side?: ReactNode; className?: string; children: ReactNode }) {
  return <section className={cx(s.panel, className)}>{(title || side) && <header className={s.phead}><h2>{title}</h2>{sub && <span className={s.psub}>{sub}</span>}{side && <div className={s.pside}>{side}</div>}</header>}{children}</section>
}
/** 取数三态：骨架、错误、内容。重新取数时保留旧内容并变淡 */
export function Load<T>({ q, h, children }: { q: { data?: T; error: unknown; isPlaceholderData?: boolean; dataUpdatedAt?: number; refetch(): unknown }; h: number; children(d: T): ReactNode }) {
  if (q.data !== undefined) return <div className={s.load} data-stale={q.isPlaceholderData || undefined}>{!!q.error && !!q.dataUpdatedAt && <p className={s.old}>没刷新成功，数据更新于 {new Date(q.dataUpdatedAt).toTimeString().slice(0, 5)}</p>}{children(q.data)}</div>
  return q.error ? <ErrorState small error={q.error} onRetry={() => q.refetch()} /> : <Skeleton h={h} style={{ borderRadius: 'var(--r-in)' }} />
}
