import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Play } from 'lucide-react'
import { Button, Empty, ErrorState, Grow, Img, Pager, SearchInput, Segmented, Skeleton, VideoGrid, cx, hang, openVideo, toastError } from '@/ui'
import { ago, count, duration } from '@/lib/format'
import { nav } from '@/lib/nav'
import { queryClient } from '@/lib/query'
import type { VideoItem } from '@/lib/types'
import { A, api, fromSearch, useCols } from './data'
import { playAll } from './queue'
import s from './space.module.css'

const ORDERS = [{ value: 'pubdate', label: '最新发布' }, { value: 'click', label: '最多播放' }, { value: 'stow', label: '最多收藏' }]
const ROWS = 4
interface Query { mid: number; order: string; tid: number; keyword: string }
interface Found { videos: VideoItem[]; raw: any[]; total: number; zones: any[] }
const search = async ({ mid, order, tid, keyword }: Query, pn: number, ps: number): Promise<Found> => {
  const d = await api.get(A + '/x/space/wbi/arc/search', { mid, pn, ps, order, tid, keyword, order_avoided: true, platform: 'web' }, { wbi: true })
  const raw: any[] = d?.list?.vlist ?? []
  return { raw, videos: raw.map((v) => fromSearch(v, mid)), total: d?.page?.count ?? 0, zones: Object.values(d?.list?.tlist ?? {}).sort((a: any, b: any) => b.count - a.count) }
}

/** 投稿：上面固定一个播放最高的作品，下面是自己翻页的列表，互不影响 */
export function Videos({ mid, self }: { mid: number; self: boolean }) {
  const best = useBest(mid)
  // 总共就一个投稿时上面已经放了，不再重复列一遍
  return <div className={s.sections}><Best mid={mid} q={best} />{best.data?.total !== 1 && <Uploads mid={mid} self={self} />}</div>
}

/** 播放最高的一个；取不到就用最新的 */
const useBest = (mid: number) => useQuery({
  queryKey: ['space', 'best', mid], staleTime: 10 * 60e3,
  queryFn: async () => {
    const one = (order: string) => search({ mid, order, tid: 0, keyword: '' }, 1, 1)
    const top = await one('click').catch(() => null)
    if (top && (!top.total || top.raw[0]?.play > 0)) return { v: top.raw[0] ?? null, total: top.total, label: '播放最高' }
    const last = await one('pubdate')
    return { v: last.raw[0] ?? null, total: last.total, label: '最新投稿' }
  },
})
function Best({ mid, q }: { mid: number; q: ReturnType<typeof useBest> }) {
  if (q.isPending) return <div className={s.featureLift}><div className={s.featureCover}><Skeleton h="auto" r="var(--r-in)" style={{ aspectRatio: '16/9' }} /></div><div className={s.featureText}><Skeleton w={64} h={14} /><Skeleton w="60%" h={24} /><Skeleton w="40%" /></div></div>
  const v = q.data?.v
  if (!v) return null
  const open = () => openVideo(fromSearch(v, mid))
  return <article className={s.feature} data-plate="row" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter') open() }}><div className={s.featureLift} data-lift>
    <div className={s.featureCover}><Img src={v.pic} w={460} h={259} eager className={s.featureImg} /><span className="num">{duration(v.length)}</span></div>
    <div className={s.featureText}>
      <small>{q.data!.label}</small>
      <h3 className={cx('clamp2', hang(v.title))} title={v.title}>{v.title}</h3>
      <p className="num">{count(v.play)}播放　{count(v.video_review)}弹幕　{ago(v.created)}</p>
      <p className={s.desc}>{v.description}</p>
    </div>
  </div></article>
}

function Uploads({ mid, self }: { mid: number; self: boolean }) {
  const [order, setOrder] = useState('pubdate'), [tid, setTid] = useState(0), [keyword, setKeyword] = useState('')
  // 记第一个视频排第几，窗口变宽、每页个数变了也还停在原来那几个附近
  const [at, setAt] = useState(0)
  const [ref, cols] = useCols(272)
  const ps = Math.min(50, cols * ROWS), page = ps ? Math.floor(at / ps) + 1 : 1
  const what: Query = { mid, order, tid, keyword }
  const opt = (pn: number) => ({ queryKey: ['space', 'videos', mid, order, tid, keyword, ps, pn], queryFn: () => search(what, pn, ps), staleTime: 5 * 60e3 })
  // 翻页、窗口变宽时旧的一页留着不闪；换排序、分区、关键词才出骨架
  const q = useQuery({ ...opt(page), enabled: ps > 0, placeholderData: (old, last) => (last && [order, tid, keyword].every((x, i) => last.queryKey[i + 3] === x) ? old : undefined) })
  // 取新结果时先沿用上次的总数，工具栏不跳
  const [known, setKnown] = useState(0)
  if (q.data && q.data.total !== known) setKnown(q.data.total)
  const total = q.data?.total ?? known, pages = ps ? Math.ceil(total / ps) : 0
  // 分区项来自结果本身；选中某个分区后结果里只剩它，所以另外记住选之前的一份
  const [zones, setZones] = useState<any[]>([])
  const list = q.data?.zones ?? [], sig = (z: any[]) => z.map((x) => x.tid + ':' + x.count).join()
  if (!tid && q.data && !q.isPlaceholderData && sig(list) !== sig(zones)) setZones(list)
  // 提前取下一页，点了就有
  useEffect(() => { if (q.data && !q.isPlaceholderData && page < pages) void queryClient.prefetchQuery(opt(page + 1)) }, [q.data, q.isPlaceholderData, page, pages])
  const head = useRef<HTMLDivElement>(null)
  const go = (n: number) => { setAt((n - 1) * ps); const e = head.current; if (e && e.getBoundingClientRect().top < 75 /* 顶栏高 */) e.scrollIntoView({ block: 'start' }) }
  const pick = (f: () => void) => { f(); setAt(0) }
  const [busy, setBusy] = useState(false)
  const all = async () => {
    setBusy(true)
    const out: VideoItem[] = []
    try {
      for (let pn = 1, more = true; more; pn++) { const d = await search(what, pn, 50); out.push(...d.videos); more = !!d.videos.length && pn * 50 < d.total }
    } catch (e) { toastError(e) }
    setBusy(false)
    // 中途断了就放已经取到的
    if (out.length) void playAll(out)
  }
  const none = !!q.data && !total && !keyword && !tid
  return <section ref={ref} className={pages > 1 ? s.paged : undefined}>
    {!none && <div ref={head} className={s.toolbar}>
      <Segmented<string> value={order} options={ORDERS} onChange={(v) => pick(() => setOrder(v))} />
      <SearchInput className={s.search} placeholder={self ? '搜索我的投稿' : '搜索 TA 的投稿'} defaultValue={keyword} onSearch={(k) => pick(() => { setKeyword(k); setTid(0) })} />
      <Grow />
      {!!total && <span className={cx(s.muted, 'num')}>{total} 个视频</span>}
      <Pager compact page={page} pages={pages} onChange={go} />
      <Button icon={<Play size={16} />} busy={busy} disabled={!total} onClick={() => void all()}>播放全部</Button>
    </div>}
    {zones.length > 1 && <div data-picks="" className={s.chips}>
      <button type="button" aria-pressed={!tid} onClick={() => pick(() => setTid(0))}>全部分区</button>
      {zones.map((z) => <button key={z.tid} type="button" aria-pressed={tid === z.tid} onClick={() => pick(() => setTid(z.tid))}>{z.name}<small className="num">{z.count}</small></button>)}
    </div>}
    {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      : q.data && !q.data.videos.length ? <Empty title={keyword ? `没有找到“${keyword}”` : self ? '你还没有投稿' : '还没有投稿视频'}>{keyword ? <p>换个关键词试试。</p> : self && <Button kind="primary" onClick={() => nav.go('creator', { tab: 'upload' })}>去投稿</Button>}</Empty>
      : <div className={s.pageOf} data-stale={q.isPlaceholderData || undefined}><VideoGrid items={q.data?.videos ?? []} loading={q.data ? 0 : ps || 12} /></div>}
    {pages > 1 && <div className={s.pages}><Pager page={page} pages={pages} onChange={go} /></div>}
  </section>
}
