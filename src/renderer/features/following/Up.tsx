import { useEffect, useMemo, useRef, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { ChevronDown, House, Plus, Radio } from 'lucide-react'
import { PinButton } from '@/features/pins/PinButton'
import { A, api } from '@/lib/api'
import { count } from '@/lib/format'
import { nav } from '@/lib/nav'
import { pinsApi, usePins } from '@/lib/pins'
import { queryClient } from '@/lib/query'
import type { VideoItem } from '@/lib/types'
import { useFollowedLive } from '@/features/live/data'
import { Avatar, Button, Empty, ErrorState, HeaderTabs, LoadMore, Page, SearchInput, Segmented, Skeleton, openMenu, toast, toastError } from '@/ui'
import { setPrefs, toSeconds, usePrefs, useUpFeed, type Tab } from './data'
import { Masonry, Videos } from './parts'
import { Split } from './Reader'
import s from './following.module.css'

interface Card { name: string; face: string; sign: string; fans: number; videos: number; following: boolean }

export function Up({ mid, tab: asked }: { mid: number; tab?: Tab }) {
  const saved = usePrefs((x) => x.upTab), tab = asked ?? saved
  const pinned = usePins((x) => x.pins.find((p) => p.mid === mid))
  const live = useFollowedLive().data?.find((l) => l.uid === mid)
  const page = useRef<HTMLDivElement>(null)
  const key = ['following', 'card', mid]
  const card = useQuery({
    queryKey: key, staleTime: 5 * 60e3,
    queryFn: async (): Promise<Card> => { const d = await api.get(A + '/x/web-interface/card', { mid }); return { name: d.card.name, face: d.card.face, sign: d.card.sign, fans: d.follower, videos: d.archive_count, following: !!d.following } },
  })
  const c = card.data, name = c?.name ?? pinned?.name ?? '', face = c?.face ?? pinned?.face
  useEffect(() => { if (pinned) pinsApi.seen(mid) }, [mid, !!pinned])

  const follow = async (on: boolean) => {
    const set = (v: boolean) => queryClient.setQueryData<Card>(key, (x) => x && { ...x, following: v, fans: x.fans + (v === x.following ? 0 : v ? 1 : -1) })
    set(on)
    try {
      await api.post(A + '/x/relation/modify', { fid: mid, act: on ? 1 : 2, re_src: 11 }, { referer: `https://space.bilibili.com/${mid}` })
      toast(on ? `已关注 ${name}` : `已取消关注 ${name}`, on ? {} : { action: { label: '撤销', onClick: () => void follow(true) } })
      void queryClient.invalidateQueries({ queryKey: ['follows'] })
    } catch (e) { set(!on); toastError(e) }
  }

  const refresh = () => { page.current?.scrollTo({ top: 0 }); void queryClient.resetQueries({ queryKey: ['following', tab === 'video' ? 'arc' : 'space', mid] }) }
  return <Page ref={page} onRefresh={refresh}>
    <Split on={tab === 'all'} scope="up">
    <header className={s.up}>
      <Avatar src={face} size={72} mid={mid} name={name} />
      <div className={s.upinfo}>
        <h1 className="clamp1">{name || <Skeleton w={160} h={28} />}</h1>
        <p className="clamp1">{c ? <><b className="num">{count(c.fans)}</b> 粉丝<b className="num">{count(c.videos)}</b> 个视频{c.sign && <span title={c.sign}>{c.sign}</span>}</> : card.isPending ? <Skeleton w={220} /> : null}</p>
      </div>
      <div className={s.upact}>
        {live && <Button icon={<Radio size={16} />} onClick={() => nav.go('room', { id: live.id })}>正在直播</Button>}
        {c && (c.following ? <Button onClick={(e) => openMenu(e.currentTarget, [{ label: '取消关注', danger: true, onClick: () => void follow(false) }])}>已关注<ChevronDown size={14} /></Button> : <Button kind="primary" icon={<Plus size={16} />} onClick={() => follow(true)}>关注</Button>)}
        {name && <PinButton pin={{ mid, name, face: face ?? '' }} />}
        <Button icon={<House size={16} />} onClick={() => nav.go('space', { mid })}>去空间</Button>
      </div>
    </header>
    <UpBody mid={mid} tab={tab} onTab={(t) => { setPrefs({ upTab: t }); if (asked) nav.replace('following', { mid }) }} />
    </Split>
  </Page>
}

const TABS: { value: Tab; label: string }[] = [{ value: 'all', label: '综合' }, { value: 'video', label: '视频' }]
type Order = 'pubdate' | 'click'
function UpBody({ mid, tab, onTab }: { mid: number; tab: Tab; onTab(t: Tab): void }) {
  const [order, setOrder] = useState<Order>('pubdate'), [keyword, setKeyword] = useState('')
  return <>
    <HeaderTabs value={tab} options={TABS} onChange={onTab} />
    {tab === 'video' && <div className={s.tools}><Segmented<Order> value={order} options={[{ value: 'pubdate', label: '最新发布' }, { value: 'click', label: '最多播放' }]} onChange={setOrder} /><SearchInput live className={s.search} defaultValue={keyword} placeholder="搜索 TA 的投稿" onSearch={setKeyword} /></div>}
    {tab === 'video' ? <UpVideos mid={mid} order={order} keyword={keyword} /> : <UpDynamics mid={mid} />}
  </>
}
function UpVideos({ mid, order, keyword }: { mid: number; order: Order; keyword: string }) {
  const PS = 40
  const q = useInfiniteQuery({
    queryKey: ['following', 'arc', mid, order, keyword], initialPageParam: 1, staleTime: 5 * 60e3,
    queryFn: ({ pageParam }) => api.get(A + '/x/space/wbi/arc/search', { mid, pn: pageParam, ps: PS, order, keyword, tid: 0, platform: 'web', order_avoided: true }, { wbi: true, referer: `https://space.bilibili.com/${mid}/video` }),
    getNextPageParam: (last: any, _, pn) => (last?.list?.vlist?.length && pn * PS < last.page.count ? pn + 1 : undefined),
  })
  const items = useMemo(() => {
    const seen = new Set<string>()
    return (q.data?.pages ?? []).flatMap((p: any) => p?.list?.vlist ?? []).filter((v: any) => !seen.has(v.bvid) && seen.add(v.bvid)).map((v: any): VideoItem => ({
      bvid: v.bvid, aid: v.aid, title: v.title, cover: v.pic, duration: toSeconds(v.length), view: typeof v.play === 'number' ? v.play : undefined, danmaku: v.video_review, pubdate: v.created,
      author: v.mid !== mid ? { mid: v.mid, name: v.author } : undefined, badge: v.is_charging_arc ? '充电专属' : v.is_union_video ? '合作' : undefined }))
  }, [q.data, mid])
  if (q.error && !items.length) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!q.isPending && !items.length) return <Empty title={keyword ? `没有找到“${keyword}”` : '还没有投稿视频'}>{keyword && <p>换个词试试。</p>}</Empty>
  return <><Videos items={items} loading={q.isPending ? 24 : 0} />{!q.isPending && <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} error={q.error} onLoad={() => q.fetchNextPage()} />}</>
}
function UpDynamics({ mid }: { mid: number }) {
  const q = useUpFeed(mid)
  const [gone, setGone] = useState<string[]>([])
  const items = useMemo(() => q.items.filter((i) => !gone.includes(i.id_str)), [q.items, gone])
  if (q.error && !items.length) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!q.isPending && !items.length && !q.hasNextPage) return <Empty title="还没有发过动态" />
  return <><Masonry items={items} loading={q.isPending} onRemoved={(id) => setGone((x) => [...x, id])} />{!q.isPending && <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} error={q.error} onLoad={() => q.fetchNextPage()} />}</>
}
