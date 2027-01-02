import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowUp, ListChecks, PenLine } from 'lucide-react'
import { useMe } from '@/lib/me'
import { nav } from '@/lib/nav'
import { isShown, useShown } from '@/lib/hidden'
import { openComposer } from '@/features/composer'
import { ShownDialog } from '@/features/pins/ShownDialog'
import { Button, Empty, ErrorState, HeaderTabs, LoadMore, Page, Segmented, Tip, toast, useGhost } from '@/ui'
import type { VideoItem } from '@/lib/types'
import { authorOf, dayOf, feedVideo, setPrefs, useFeed, usePrefs, type FeedType, type Tab } from './data'
import { Masonry, Section, Videos } from './parts'
import { Split } from './Reader'
import s from './following.module.css'

const TABS: { value: Tab; label: string }[] = [{ value: 'all', label: '综合' }, { value: 'video', label: '视频' }]
const KINDS: { value: FeedType; label: string }[] = [{ value: 'all', label: '全部' }, { value: 'draw', label: '图文' }, { value: 'article', label: '专栏' }, { value: 'pgc', label: '番剧更新' }]
const DRY = 8
const DAYS = ['今天', '昨天', '更早'] as const

export function All({ tab: asked }: { tab?: Tab }) {
  const saved = usePrefs((x) => x.tab), shown = useShown(), me = useMe()
  const tab = asked ?? saved
  const [kind, setKind] = useState<FeedType>('all')
  const [managing, setManaging] = useState(false)
  const feed = useFeed(tab === 'video' ? 'video' : kind)
  const page = useRef<HTMLDivElement>(null)
  // dry = 末尾连续多少页一条都没选中。只选了几位不常更新的 UP 时，翻一阵就停下来问，不无限往前翻
  const [items, fresh, dry] = useMemo(() => {
    const show = (i: any) => { const a = authorOf(i); return !a.person || isShown(shown, a.mid) }, pages = feed.data?.pages ?? []
    return [feed.items.filter(show), feed.fresh.filter(show).length, pages.length - 1 - pages.findLastIndex((p) => p.items.some(show))]
  }, [feed.items, feed.fresh, shown])
  const [allow, setAllow] = useState(DRY)
  useEffect(() => setAllow(DRY), [shown, tab, kind])
  const top = () => page.current?.scrollTo({ top: 0 })
  const pull = async () => { const n = await feed.pull(); if (n >= 0) top(); if (n === 0) toast('已经是最新的了') }
  const change = (t: Tab) => { setPrefs({ tab: t }); if (asked) nav.replace('following', {}); top() }
  const none = shown.only && !shown.ups.length
  const more = !!feed.hasNextPage, stuck = more && !feed.isFetchingNextPage && (none || dry >= allow), waiting = feed.isPending || (!items.length && more && !feed.error && !stuck)
  const empty = !waiting && !items.length

  // 没登录时整页只有这一个登录入口，不出右栏和筛选
  if (me && !me.isLogin) return <Page><HeaderTabs value={tab} options={TABS} onChange={change} /><Empty title="登录后才能看动态"><p>关注的 UP 发了内容会出现在这里。</p><Button kind="primary" onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></Empty></Page>
  const label = '选择显示哪些 UP'
  const further = () => { setAllow(dry + DRY); void feed.fetchNextPage() }
  return <Page ref={page} onRefresh={() => void pull()} fabs={<><Tip text="发动态"><button type="button" aria-label="发动态" onClick={() => openComposer()}><PenLine size={19} /></button></Tip><Tip text={label}><button type="button" aria-label={label} onClick={() => setManaging(true)}><ListChecks size={19} /></button></Tip></>}>
    <HeaderTabs value={tab} options={TABS} onChange={change} />
    <Split on={tab === 'all'} scope={kind}>
    {tab === 'all' && <div className={s.tools}><Segmented value={kind} options={KINDS} onChange={(k) => { setKind(k); top() }} /></div>}
    <div className={s.fresh}>{fresh > 0 && <Fresh><Button className="clear" busy={feed.pulling} icon={<ArrowUp size={16} />} onClick={pull}>有 {fresh} 条{tab === 'video' ? '新视频' : '新动态'}</Button></Fresh>}</div>
    <div>
      {feed.error && !feed.items.length ? <ErrorState error={feed.error} onRetry={() => feed.refetch()} />
        : empty ? <Empty title={none ? '还没有选要显示的 UP' : feed.items.length ? '选中的 UP 最近没有更新' : '还没有更新'}>{feed.items.length ? <><Button onClick={() => setManaging(true)}>选择显示哪些 UP</Button>{stuck && !none && <Button onClick={further}>继续往前找</Button>}</> : <p>关注的 UP 发了内容会出现在这里。</p>}</Empty>
          : tab === 'video' ? <ByDay items={items} loading={waiting || feed.isFetchingNextPage} />
            : <Masonry key={kind} items={items} loading={waiting} />}
      {!empty && stuck ? <div className={s.further}><Button onClick={further}>继续往前找</Button></div> : !empty && !feed.isPending && <LoadMore more={more} busy={feed.isFetchingNextPage} error={feed.items.length ? feed.error : undefined} onLoad={() => feed.fetchNextPage()} />}
    </div>
    </Split>
    <ShownDialog open={managing} onClose={() => setManaging(false)} />
  </Page>
}

function Fresh({ children }: { children: ReactNode }) { const ref = useRef<HTMLDivElement>(null); useGhost(ref); return <div ref={ref}>{children}</div> }
function ByDay({ items, loading }: { items: any[]; loading: boolean }) {
  const groups = useMemo(() => {
    const seen = new Set<string>(), g: Record<string, VideoItem[]> = {}
    for (const i of items) { const v = feedVideo(i); if (v && !seen.has(v.bvid)) { seen.add(v.bvid); (g[dayOf(v.pubdate ?? 0)] ??= []).push(v) } }
    return g
  }, [items])
  const days = DAYS.filter((d) => groups[d])
  if (!days.length) return <Videos items={[]} loading={24} />
  return <>{days.map((d, i) => <Section key={d} title={d}><Videos items={groups[d]} inFeed loading={loading && i === days.length - 1 ? 6 : 0} /></Section>)}</>
}
