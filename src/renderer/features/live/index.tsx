import { useCallback, useState, type MouseEvent } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { Avatar, Button, Empty, ErrorState, Fold, Img, LoadMore, Page, Skeleton, Tabs, cx, hang, openMenu } from '@/ui'
import { count } from '@/lib/format'
import { onAirFor } from './time'
import { nav } from '@/lib/nav'
import { useMe } from '@/lib/me'
import { queryClient } from '@/lib/query'
import { areaRooms, areas, recommended, useFollowedLive, type LiveCard } from './data'
import s from './live.module.css'

const enter = (r: LiveCard) => nav.go('room', { id: r.id })
const menu = (r: LiveCard) => (e: MouseEvent) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, [{ label: '进入直播间', onClick: () => enter(r) }, ...(r.uid ? [{ label: `查看 ${r.uname}`, onClick: () => nav.go('space', { mid: r.uid }) }] : [])]) }

function Card({ r }: { r: LiveCard }) {
  return <article data-plate="grid" className={s.card} tabIndex={0} onClick={() => enter(r)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) enter(r) }}
    onContextMenu={menu(r)}><div className={s.lift} data-lift="">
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

/** 关注的主播：认人为主，头像和名字在前，封面缩在右边 */
function Host({ r }: { r: LiveCard }) {
  const time = onAirFor(r.since)
  return <button type="button" data-plate="row" className={s.host} onClick={() => enter(r)} onContextMenu={menu(r)}><span className={s.hostIn} data-lift="">
    <Avatar src={r.face} size={56} />
    <span className={s.who}>
      <b className="clamp1" title={r.uname}>{r.uname}</b>
      <span className="clamp1" title={r.title}>{r.title}</span>
      <small className="clamp1 num">{[r.area, time].filter(Boolean).join(' · ')}</small>
    </span>
    <span className={s.thumb}><Img src={r.cover} w={136} h={77} className={s.thumbImg} eager /><span className={s.heat}><Users size={12} />{count(r.online)}</span></span>
  </span></button>
}
const HostSkeletons = () => <>{Array.from({ length: 4 }, (_, i) => <div key={i} className={s.hostIn}><Skeleton w={56} h={56} style={{ borderRadius: '50%' }} /><span className={s.who}><Skeleton w="60%" /><Skeleton w="90%" h={12} style={{ marginTop: 8 }} /></span><Skeleton w={136} h={77} style={{ borderRadius: 'var(--r-md)' }} /></div>)}</>

/** 正在直播的关注，全部列出来。没人在播时只占一行 */
function Followed() {
  const me = useMe(), q = useFollowedLive(), list = q.data
  const note = me && !me.isLogin ? <>登录后能看到关注的主播<Button small onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></> : list && !list.length ? '关注的主播现在都没开播' : null
  return <section className={s.section}>
    <div className={s.sectionHead}><h2>正在直播</h2>{note ? <span className={s.note}>{note}</span> : !!list && <small className="num">{list.length}</small>}</div>
    {note ? null : q.error && !list ? <ErrorState small error={q.error} onRetry={() => q.refetch()} /> : <div className={s.hosts}>{list ? list.map((r) => <Host key={r.id} r={r} />) : <HostSkeletons />}</div>}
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
    const ro = new ResizeObserver(() => { if (el.clientWidth) setOver(el.clientHeight > 32) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [area.parent])
  const current = tree.data?.find((a) => a.id === area.parent)
  const subs = current?.subs ?? []
  // 收起时只露一行，把选中的小区提到前面；等收完再提，免得动画里跳一下
  const chips = (all: boolean) => { const picked = !all && subs.find((x) => x.id === area.sub); return [{ id: 0, name: '全部' }, ...(picked ? [picked, ...subs.filter((x) => x !== picked)] : subs)] }
  const refresh = () => { void queryClient.resetQueries({ queryKey: ['live', 'rooms'] }); void queryClient.invalidateQueries({ queryKey: ['live', 'followed'] }) }

  return <Page onRefresh={refresh}>
    <Followed />
    <div className={s.filter}>
      <div className={s.tabsRow}><Tabs value={area.parent} options={[{ value: 0, label: '推荐' }, ...(tree.data ?? []).map((a) => ({ value: a.id, label: a.name }))]} onChange={(v) => { setArea({ parent: v, sub: 0 }); setAllSubs(false) }} /></div>
      {subs.length > 0 && <div className={s.subs}>
        <Fold key={area.parent} open={allSubs} peek="28px" className={s.fold}>{(full) => <div ref={chipRow} data-picks="" className={s.chips} role="tablist">
          {chips(full).map((x) => <button key={x.id} type="button" role="tab" aria-selected={x.id === area.sub} onClick={() => { setArea({ parent: area.parent, sub: x.id }); setAllSubs(false) }}>{x.name}</button>)}
        </div>}</Fold>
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
