import { useCallback, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, Users } from 'lucide-react'
import { Avatar, Button, Empty, ErrorState, Img, LoadMore, Page, Skeleton, Tabs, cx, hang, openMenu } from '@/ui'
import { count } from '@/lib/format'
import { nav } from '@/lib/nav'
import { useMe } from '@/lib/me'
import { queryClient } from '@/lib/query'
import { areaRooms, areas, followedLive, recommended, type LiveCard } from './data'
import s from './live.module.css'

function Card({ r }: { r: LiveCard }) {
  const open = () => nav.go('room', { id: r.id })
  return <article data-plate="grid" className={s.card} tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open() }}
    onContextMenu={(e) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, [{ label: '进入直播间', onClick: open }, ...(r.uid ? [{ label: `查看 ${r.uname}`, onClick: () => nav.go('space', { mid: r.uid }) }] : [])]) }}><div className={s.lift} data-lift="">
    <div className={s.coverBox}>
      <Img src={r.cover} w={360} h={203} className={s.cover} eager />
      <div className={s.meta}><span className="num"><Users size={12} />{count(r.online)}</span>{r.area && <span className="clamp1">{r.area}</span>}</div>
    </div>
    <div className={s.body}>
      <Avatar src={r.face} size={36} />
      <div>
        <h3 className={cx('clamp1', hang(r.title))} title={r.title}>{r.title}</h3>
        <button type="button" className="clamp1" onClick={(e) => { e.stopPropagation(); if (r.uid) nav.go('space', { mid: r.uid }) }}>{r.uname}</button>
      </div>
    </div>
  </div></article>
}
const Skeletons = ({ n }: { n: number }) => <>{Array.from({ length: n }, (_, i) => <div key={i}><Skeleton h="auto" style={{ borderRadius: 'var(--r-in)', aspectRatio: '16/9' }} /><Skeleton w="88%" style={{ marginTop: 12 }} /><Skeleton w="45%" style={{ marginTop: 8 }} /></div>)}</>

/** 关注的直播：默认两行，多了可展开 */
function Followed() {
  const me = useMe()
  const q = useQuery({ queryKey: ['live', 'followed', me?.mid], queryFn: followedLive, enabled: !!me?.isLogin, refetchInterval: 60e3 })
  const [all, setAll] = useState(false)
  const [cols, setCols] = useState(6)
  const measure = (el: HTMLDivElement | null) => {
    if (!el) return
    const ro = new ResizeObserver(() => { if (el.clientWidth) setCols(getComputedStyle(el).gridTemplateColumns.split(' ').length) })
    ro.observe(el)
    return () => ro.disconnect()
  }
  const list = q.data ?? []
  return <section className={s.section}>
    <div className={s.sectionHead}><h2>关注的直播</h2>{q.data && <small className="num">{list.length}</small>}</div>
    {me && !me.isLogin ? <div className={s.note}>登录后能看到关注的主播<Button small onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></div>
      : q.error && !q.data ? <ErrorState small error={q.error} onRetry={() => q.refetch()} />
      : q.data && !list.length ? <div className={s.note}>关注的主播现在都没开播，先看看下面的推荐</div>
      : <div className={s.grid} ref={measure}>{q.data ? (all ? list : list.slice(0, cols * 2)).map((r) => <Card key={r.id} r={r} />) : <Skeletons n={cols} />}</div>}
    {list.length > cols * 2 && <div className={s.expand}><Button small kind="ghost" icon={all ? <ChevronUp size={14} /> : <ChevronDown size={14} />} onClick={() => setAll(!all)}>{all ? '收起' : `展开全部 ${list.length} 个`}</Button></div>}
  </section>
}

export default function LivePage() {
  const [area, setArea] = useState<{ parent: number; sub: number }>({ parent: 0, sub: 0 })
  const [allSubs, setAllSubs] = useState(false)
  const tree = useQuery({ queryKey: ['live', 'areas'], queryFn: areas, staleTime: 3600e3 })
  const key = ['live', 'rooms', area.parent, area.sub]
  const q = useInfiniteQuery({
    queryKey: key, initialPageParam: 1,
    queryFn: ({ pageParam }) => (area.parent ? areaRooms(area.parent, area.sub, pageParam) : recommended(pageParam)),
    getNextPageParam: (last, pages) => (last.more ? pages.length + 1 : undefined),
  })
  // 翻页期间排名在变，会有重复
  const seen = new Set<number>()
  const rooms = q.data?.pages.flatMap((p) => p.list).filter((r) => !seen.has(r.id) && !!seen.add(r.id)) ?? []
  // 小分区一行放不下时才给“全部分区”
  const [over, setOver] = useState(false)
  const chipRow = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const ro = new ResizeObserver(() => { if (el.clientWidth && el.dataset.all === undefined) setOver(el.scrollHeight > el.clientHeight + 4) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [area.parent])
  const current = tree.data?.find((a) => a.id === area.parent)
  const subs = current?.subs ?? []
  // 收起时只露一行，把选中的小区提到前面
  const picked = !allSubs && subs.find((x) => x.id === area.sub)
  const chips = [{ id: 0, name: '全部' }, ...(picked ? [picked, ...subs.filter((x) => x !== picked)] : subs)]
  const refresh = () => { void queryClient.resetQueries({ queryKey: ['live', 'rooms'] }); void queryClient.invalidateQueries({ queryKey: ['live', 'followed'] }) }

  return <Page onRefresh={refresh}>
    <Followed />
    <div className={s.filter}>
      <div className={s.tabsRow}><Tabs value={area.parent} options={[{ value: 0, label: '推荐' }, ...(tree.data ?? []).map((a) => ({ value: a.id, label: a.name }))]} onChange={(v) => { setArea({ parent: v, sub: 0 }); setAllSubs(false) }} /></div>
      {subs.length > 0 && <div className={s.subs}>
        <div ref={chipRow} data-all={allSubs || undefined} className={cx(s.chips, allSubs && s.all)} role="tablist">
          {chips.map((x) => <button key={x.id} type="button" role="tab" aria-selected={x.id === area.sub} onClick={() => { setArea({ parent: area.parent, sub: x.id }); setAllSubs(false) }}>{x.name}</button>)}
        </div>
        {(over || allSubs) && <Button small kind="ghost" aria-expanded={allSubs} onClick={() => setAllSubs(!allSubs)}>{allSubs ? '收起' : '全部分区'}</Button>}
      </div>}
    </div>
    {q.error && !rooms.length ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
      : q.data && !rooms.length ? <Empty title="这个分区现在没有直播">换个分区看看</Empty>
      : <>
        <div className={s.grid}>{rooms.map((r) => <Card key={r.id} r={r} />)}{(q.isPending || q.isFetchingNextPage) && <Skeletons n={12} />}</div>
        {!q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />}
      </>}
  </Page>
}
