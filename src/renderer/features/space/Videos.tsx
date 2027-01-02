import { useMemo, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Play } from 'lucide-react'
import { Button, Empty, ErrorState, Grow, Img, LoadMore, SearchInput, Segmented, Skeleton, VideoGrid, cx, hang, openVideo, toastError } from '@/ui'
import { ago, count, duration } from '@/lib/format'
import { nav } from '@/lib/nav'
import type { VideoItem } from '@/lib/types'
import { A, api, fromSearch } from './data'
import { playAll } from './queue'
import s from './space.module.css'

const ORDERS = [{ value: 'pubdate', label: '最新发布' }, { value: 'click', label: '最多播放' }, { value: 'stow', label: '最多收藏' }]
const PS = 40
interface Query { mid: number; order: string; keyword: string }
interface Found { videos: VideoItem[]; raw: any[]; total: number }
const search = async ({ mid, order, keyword }: Query, pn: number, ps: number): Promise<Found> => {
  const d = await api.get(A + '/x/space/wbi/arc/search', { mid, pn, ps, order, tid: 0, keyword, order_avoided: true, platform: 'web' }, { wbi: true })
  const raw: any[] = d?.list?.vlist ?? []
  return { raw, videos: raw.map((v) => fromSearch(v, mid)), total: d?.page?.count ?? 0 }
}

/** 投稿：上面固定一个播放最高的作品，下面是一直往下滑的列表，互不影响 */
export function Videos({ mid, self }: { mid: number; self: boolean }) {
  const best = useBest(mid)
  // 总共就一个投稿时上面已经放了，不再重复列一遍
  return <div className={s.sections}><Best mid={mid} q={best} />{best.data?.total !== 1 && <Uploads mid={mid} self={self} />}</div>
}

/** 播放最高的一个；取不到就用最新的 */
const useBest = (mid: number) => useQuery({
  queryKey: ['space', 'best', mid], staleTime: 10 * 60e3,
  queryFn: async () => {
    const one = (order: string) => search({ mid, order, keyword: '' }, 1, 1)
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
  const [order, setOrder] = useState('pubdate'), [keyword, setKeyword] = useState('')
  const what: Query = { mid, order, keyword }
  // 一直往下滑，不分页，也不按分区筛（用户 2027-01-02）
  const q = useInfiniteQuery({
    queryKey: ['space', 'videos', mid, order, keyword], staleTime: 5 * 60e3, initialPageParam: 1,
    queryFn: ({ pageParam }) => search(what, pageParam, PS),
    getNextPageParam: (d: Found, _, pn: number) => (d.videos.length && pn * PS < d.total ? pn + 1 : undefined),
  })
  // 下滑途中 UP 又发了新的，后面的页会整体错一位，同一个会来两次
  const videos = useMemo(() => [...new Map((q.data?.pages ?? []).flatMap((d) => d.videos).map((v) => [v.bvid, v])).values()], [q.data])
  // 取新结果时先沿用上次的总数，工具栏不跳
  const [known, setKnown] = useState(0), now = q.data?.pages[0]?.total
  if (now !== undefined && now !== known) setKnown(now)
  const total = now ?? known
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
  const none = !!q.data && !total && !keyword
  return <section>
    {!none && <div className={s.toolbar}>
      <Segmented<string> value={order} options={ORDERS} onChange={setOrder} />
      <SearchInput className={s.search} placeholder={self ? '搜索我的投稿' : '搜索 TA 的投稿'} defaultValue={keyword} onSearch={setKeyword} />
      <Grow />
      {!!total && <span className={cx(s.muted, 'num')}>{total} 个视频</span>}
      <Button icon={<Play size={16} />} busy={busy} disabled={!total} onClick={() => void all()}>播放全部</Button>
    </div>}
    {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      : q.data && !videos.length ? <Empty title={keyword ? `没有找到“${keyword}”` : self ? '你还没有投稿' : '还没有投稿视频'}>{keyword ? <p>换个关键词试试。</p> : self && <Button kind="primary" onClick={() => nav.go('creator', { tab: 'upload' })}>去投稿</Button>}</Empty>
      : <><VideoGrid items={videos} loading={q.data ? 0 : 12} />{q.data && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />}</>}
  </section>
}
