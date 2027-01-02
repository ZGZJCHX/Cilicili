import { useCallback, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react'
import { A, api } from '@/lib/api'
import { nav } from '@/lib/nav'
import { Button, Empty, ErrorState, Fold, Img, LoadMore, Select, Skeleton, Tabs, cx, hang } from '@/ui'
import type { Condition, IndexItem } from './data'
import s from './bangumi.module.css'

const TYPES = [{ value: 1, label: '番剧' }, { value: 4, label: '国创' }, { value: 2, label: '电影' }, { value: 5, label: '电视剧' }, { value: 3, label: '纪录片' }, { value: 7, label: '综艺' }]
interface Choice { filters: Record<string, string>; order?: string; asc: boolean }
const EMPTY: Choice = { filters: {}, asc: false }

export function Catalog() {
  const [type, setType] = useState(1)
  // 每个分类各记各的筛选
  const [all, setAll] = useState<Record<number, Choice>>({})
  const [open, setOpen] = useState(false)
  // 风格一行放不下时才给"更多"
  const [over, setOver] = useState(false)
  const chips = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const ro = new ResizeObserver(() => { if (el.clientHeight) setOver(el.clientHeight > 32) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [type])
  const pick = all[type] ?? EMPTY
  const set = (p: Partial<Choice>) => setAll({ ...all, [type]: { ...pick, ...p } })
  const cond = useQuery({ queryKey: ['pgc-cond', type], staleTime: 30 * 60e3, queryFn: () => api.get<Condition>(A + '/pgc/season/index/condition', { season_type: type, type: 1 }) })
  const order = cond.data?.order.find((o) => o.field === pick.order) ?? cond.data?.order[0]
  const asc = pick.asc && !!order?.sort.includes('1')
  const q = useInfiniteQuery({
    queryKey: ['pgc-index', type, pick.filters, order?.field, asc], enabled: !!cond.data, initialPageParam: 1,
    queryFn: ({ pageParam }) => api.get<{ has_next: number; num: number; total: number; list: IndexItem[] | null }>(A + '/pgc/season/index/result', {
      st: type, season_type: type, type: 1, order: order!.field, sort: asc ? 1 : 0, page: pageParam, pagesize: 40,
      ...Object.fromEntries(cond.data!.filter.map((f) => [f.field, pick.filters[f.field] ?? '-1'])),
    }),
    getNextPageParam: (l) => (l.has_next ? l.num + 1 : undefined),
  })
  const seen = new Set<number>()
  const list = (q.data?.pages.flatMap((p) => p.list ?? []) ?? []).filter((x) => !seen.has(x.season_id) && !!seen.add(x.season_id))
  const style = cond.data?.filter.find((f) => f.field === 'style_id')
  const rest = cond.data?.filter.filter((f) => f !== style) ?? []
  const filtered = Object.values(pick.filters).some((v) => v !== '-1')
  const error = cond.error ?? q.error
  return <section className={s.section} id="pgc-index">
    <div className={s.head}><h2>索引</h2><Tabs value={type} onChange={(v) => { setType(v); setOpen(false) }} options={TYPES} />
      {q.data && <span className={cx(s.total, 'num')}>{q.data.pages[0].total} 部</span>}</div>
    {cond.data && <div className={s.filters}>
      {style && <div className={s.styles}>
        <Fold key={type} open={open} peek="28px" className={s.fold}><div ref={chips} data-picks="" className={s.chips}>{style.values.map((v) => <button key={v.keyword} aria-pressed={(pick.filters[style.field] ?? '-1') === v.keyword} onClick={() => set({ filters: { ...pick.filters, [style.field]: v.keyword } })}>{v.keyword === '-1' ? '全部风格' : v.name}</button>)}</div></Fold>
        {(over || open) && <Button small kind="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '收起' : '更多'}</Button>}
      </div>}
      <div className={s.selects}>
        {rest.map((f) => <Select key={f.field} label={f.name} value={pick.filters[f.field] ?? '-1'} options={f.values.map((v) => ({ value: v.keyword, label: v.name }))} onChange={(v) => set({ filters: { ...pick.filters, [f.field]: v } })} />)}
        {filtered && <Button kind="ghost" onClick={() => set({ filters: {} })}>清除筛选</Button>}
        <span className={s.spacer} />
        {order && <Select label="排序" value={order.field} options={cond.data.order.map((o) => ({ value: o.field, label: o.name }))} onChange={(v) => set({ order: v })} />}
        {order?.sort.includes('1') && <Button icon={asc ? <ArrowUpNarrowWide size={16} /> : <ArrowDownWideNarrow size={16} />} onClick={() => set({ asc: !asc })}>{asc ? '从低到高' : '从高到低'}</Button>}
      </div>
    </div>}
    {error && !list.length ? <ErrorState error={error} onRetry={() => (cond.error ? cond.refetch() : q.refetch())} />
      : !q.isPending && !list.length ? <Empty title="没有符合条件的内容"><Button onClick={() => set({ filters: {} })}>清除筛选</Button></Empty>
      : <div className={s.posters}>
        {list.map((x) => <button key={x.season_id} className={s.poster} data-plate="grid" title={x.title} onClick={() => nav.go('season', { seasonId: x.season_id })}><span className={s.lift} data-lift>
          <span className={s.pcover}>
            <Img src={x.cover} w={200} h={266} />
            {['大会员', '付费', '限免', '独家'].includes(x.badge) && <i>{x.badge}</i>}
            <span className="num"><em>{x.index_show}</em>{x.score && <strong>{x.score}</strong>}</span>
          </span>
          <b className={cx('clamp2', hang(x.title))}>{x.title}</b>
          <small className="clamp1 num">{x.order}</small>
        </span></button>)}
        {q.isPending && Array.from({ length: 16 }, (_, i) => <div key={i}><Skeleton h="auto" style={{ borderRadius: 'var(--r-in)', aspectRatio: '3/4' }} /><Skeleton w="80%" style={{ marginTop: 8 }} /></div>)}
      </div>}
    {!!list.length && <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => q.fetchNextPage()} />}
  </section>
}
