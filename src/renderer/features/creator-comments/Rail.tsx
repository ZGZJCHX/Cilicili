import { Fragment } from 'react'
import { count, ago } from '@/lib/format'
import { Img, LoadMore, Select, Skeleton, Button, cx, hang } from '@/ui'
import type { useArcs } from './data'
import s from './cc.module.css'

type Props = ReturnType<typeof useArcs> & { bvid?: string; onPick(bvid: string | undefined): void; kind: 'reply' | 'danmaku' }
/** 左侧稿件筛选。窄窗口时换成下拉（RailSelect） */
export function Rail({ q, arcs, bvid, onPick, kind }: Props) {
  const unit = kind === 'reply' ? '评论' : '弹幕'
  return <aside data-picks="" className={s.rail} aria-label="按稿件筛选">
    <button type="button" className={s.arcAll} aria-current={!bvid || undefined} onClick={() => onPick(undefined)}>全部稿件</button>
    {arcs.map((a) => <Fragment key={a.bvid}><button type="button" className={s.arc} aria-current={bvid === a.bvid || undefined} onClick={() => onPick(a.bvid)} title={a.title}>
      <Img src={a.cover} w={106} h={60} className={s.arcCover} />
      <span className={s.arcText}><span className={cx('clamp2', hang(a.title))}>{a.title}</span><small className="num">{count(a[kind])} {unit}　{ago(a.ptime)}</small></span>
    </button></Fragment>)}
    {q.isPending && Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={72} style={{ marginTop: 8, borderRadius: 'var(--r-in)' }} />)}
    {q.error && !arcs.length && <div className={s.note}>稿件没能加载<Button small onClick={() => q.refetch()}>重试</Button></div>}
    {!q.isPending && <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : null} onLoad={() => q.fetchNextPage()} endText="" />}
  </aside>
}
export function RailSelect({ arcs, bvid, onPick }: Props) {
  const opts = [{ value: '', label: '全部稿件' }, ...arcs.slice(0, 40).map((a) => ({ value: a.bvid, label: a.title.length > 28 ? a.title.slice(0, 28) + '…' : a.title }))]
  if (bvid && !opts.some((o) => o.value === bvid)) opts.push({ value: bvid, label: bvid })
  return <span className={s.railSelect}><Select value={bvid ?? ''} options={opts} onChange={(v) => onPick(v || undefined)} /></span>
}
