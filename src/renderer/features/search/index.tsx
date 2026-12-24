/** 搜索结果页 */
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { nav } from '@/lib/nav'
import { Button, Empty, ErrorState, HeaderTabs, LoadMore, Page, Segmented, Select, VideoGrid, useScroller } from '@/ui'
import { toRoom, toVideo } from './convert'
import { NO_FILTERS, useOverview, useTypeSearch, videoParams, type Filters, type Page as Data, type SearchType } from './data'
import { ArticleCard, ArticleSkeleton, PgcCard, UserCard, UserSkeleton, useRelations } from './cards'
import { useHighlight } from './highlight'
import { ZONES } from './zones'
import s from './search.module.css'

const TABS: { value: SearchType; label: string }[] = [
  { value: 'all', label: '综合' }, { value: 'video', label: '视频' }, { value: 'media_bangumi', label: '番剧' }, { value: 'media_ft', label: '影视' },
  { value: 'live_room', label: '直播' }, { value: 'bili_user', label: 'UP 主' }, { value: 'article', label: '专栏' },
]
const ORDERS = [{ value: 'totalrank', label: '综合排序' }, { value: 'click', label: '最多播放' }, { value: 'pubdate', label: '最新发布' }, { value: 'dm', label: '最多弹幕' }, { value: 'stow', label: '最多收藏' }]
const DURATIONS = [{ value: 0, label: '全部时长' }, { value: 1, label: '10 分钟以下' }, { value: 2, label: '10-30 分钟' }, { value: 3, label: '30-60 分钟' }, { value: 4, label: '60 分钟以上' }]
const DAYS = [{ value: 0, label: '不限时间' }, { value: 1, label: '最近一天' }, { value: 7, label: '最近一周' }, { value: 180, label: '最近半年' }]
const USER_ORDERS = [{ value: '', label: '默认排序' }, { value: 'fans0', label: '粉丝从多到少' }, { value: 'fans1', label: '粉丝从少到多' }, { value: 'level0', label: '等级从高到低' }]
const LIVE_ORDERS = [{ value: 'online', label: '综合排序' }, { value: 'live_time', label: '最新开播' }]
const ARTICLE_ORDERS = [{ value: 'totalrank', label: '综合排序' }, { value: 'pubdate', label: '最新发布' }, { value: 'click', label: '最多阅读' }, { value: 'attention', label: '最多喜欢' }, { value: 'scores', label: '最多评论' }]
const CATEGORIES = [[0, '全部分类'], [1, '游戏'], [2, '动画'], [28, '影视'], [3, '生活'], [29, '兴趣'], [16, '轻小说'], [17, '科技'], [41, '笔记']].map(([value, label]) => ({ value: value as number, label: label as string }))

// 顶栏标签的 count 类型只写了 number，实际也接受 "999+"。0 条不写数字；窄窗口全不写，否则搜索框会被挤到窗口按钮下面
const roomy = matchMedia('(min-width: 1280px)')
const onRoomy = (f: () => void) => { roomy.addEventListener('change', f); return () => roomy.removeEventListener('change', f) }
const tabCount = (n: number | undefined) => (!n ? undefined : n >= 1000 ? '999+' : n)

export default function Search({ q, type: raw }: { q: string; type?: string }) {
  const type: SearchType = TABS.some((t) => t.value === raw) ? (raw as SearchType) : 'all'
  const overview = useOverview(q), wide = useSyncExternalStore(onRoomy, () => roomy.matches)
  const root = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [words, setWords] = useState<string[]>([])
  // 各分类的排序和筛选放在页面这一层：切到别的分类再切回来还在
  const kept = useRef(new Map<string, unknown>()).current
  useHighlight(root, [...new Set([...(overview.data?.hits ?? []), ...words])])
  const go = (t: SearchType) => { nav.replace('search', { q, type: t === 'all' ? undefined : t }); scroller.current?.scrollTo({ top: 0 }) }
  // 番剧 / 影视：综合接口的数量经常是 0，分类接口有时整个返回空而综合接口里却有匹配项，两边合起来算
  const bangumi = useTypeSearch(q, 'media_bangumi', {}), ft = useTypeSearch(q, 'media_ft', {})
  const matched = (t: 'media_bangumi' | 'media_ft') => (overview.data?.pgc ?? []).filter((p: any) => p.type === t)
  const pgcCount = (t: 'media_bangumi' | 'media_ft', query: Query) => (query.data ? query.data.pages[0].total || matched(t).length : undefined)
  const counts = { ...overview.data?.counts, media_bangumi: pgcCount('media_bangumi', bangumi), media_ft: pgcCount('media_ft', ft) }
  if (!q) return <Page><Empty title="想看点什么">在顶部搜索框里输入关键词，或者粘贴视频链接。</Empty></Page>
  const report = (w: string[]) => { if (w.some((x) => !words.includes(x))) setWords([...new Set([...words, ...w])]) }

  return <Kept value={kept}><Page ref={scroller}>
    <HeaderTabs value={type} onChange={go} options={TABS.map((t) => ({ ...t, count: (wide ? tabCount(counts[t.value]) : undefined) as number | undefined }))} />
    <div ref={root} className={s.root}>
      {type === 'all' && <All key={q} q={q} overview={overview} go={go} report={report} />}
      {type === 'video' && <Videos q={q} report={report} />}
      {(type === 'media_bangumi' || type === 'media_ft') && <Pgc key={type} q={q} type={type} go={go} report={report} matched={matched(type)} />}
      {type === 'live_room' && <Live q={q} go={go} report={report} />}
      {type === 'bili_user' && <Users q={q} go={go} report={report} />}
      {type === 'article' && <Articles q={q} go={go} report={report} />}
    </div>
  </Page></Kept>
}

const Kept = createContext(new Map<string, unknown>())
function useKept<T>(key: string, initial: T) {
  const map = useContext(Kept)
  const [v, setV] = useState<T>(() => (map.has(key) ? (map.get(key) as T) : initial))
  const set = (next: T) => { map.set(key, next); setV(next) }
  return [v, set] as const
}
/** 换排序或筛选时先留着旧结果（变淡），不闪一屏骨架；列表从头看起 */
function Results({ stale, children }: { stale: boolean; children: React.ReactNode }) {
  const scroller = useScroller()
  useEffect(() => { if (stale) scroller.current?.scrollTo({ top: 0 }) }, [stale, scroller])
  return <div className={stale ? s.stale : undefined} aria-busy={stale}>{children}</div>
}

type Report = (w: string[]) => void
type Query = ReturnType<typeof useTypeSearch>
/** 合并各页，按 id 去重；顺带把命中词交给页面高亮 */
function useItems(query: Query, id: (x: any) => unknown, report: Report) {
  const pages: Data[] = query.data?.pages ?? []
  const seen = new Set<unknown>(), items: any[] = []
  for (const p of pages) for (const x of p.items) if (!seen.has(id(x))) { seen.add(id(x)); items.push(x) }
  const hits = pages.flatMap((p) => p.hits)
  if (hits.length) queueMicrotask(() => report(hits))
  return { items, total: pages[0]?.total ?? 0 }
}
const More = ({ query }: { query: Query }) => <LoadMore more={!!query.hasNextPage} busy={query.isFetchingNextPage} error={query.isFetchNextPageError ? query.error : undefined} onLoad={() => void query.fetchNextPage()} />

function NoResult({ title, hint, children }: { title: string; hint: string; children?: React.ReactNode }) {
  return <Empty title={title}><p>{hint}</p><div className={s.actions}>{children}</div></Empty>
}
const seeVideos = (go: (t: SearchType) => void) => <Button kind="primary" onClick={() => go('video')}>看视频结果</Button>

function All({ q, overview, go, report }: { q: string; overview: ReturnType<typeof useOverview>; go(t: SearchType): void; report: Report }) {
  const d = overview.data
  // 第一页来自综合接口，之后按视频分类接着翻
  const rest = useTypeSearch(q, 'video', videoParams(NO_FILTERS), { from: 2, enabled: !!d && d.pages > 1 })
  const more = useItems(rest, (x) => x.bvid, report)
  const rel = useRelations((d?.users ?? []).map((u: any) => u.mid))
  if (overview.isPending) return <VideoGrid items={[]} loading={18} />
  if (overview.isError) return <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
  const seen = new Set(d!.videos.map((v: any) => v.bvid))
  const videos = [...d!.videos, ...more.items.filter((v) => !seen.has(v.bvid))].map(toVideo)
  const { users, pgc } = d!
  if (!videos.length && !users.length && !pgc.length) return <NoResult title={`没有找到“${q}”`} hint="换个词，或者少打几个字试试。" />
  return <>
    {(users.length > 0 || pgc.length > 0) && <div className={s.top}>
      {users.slice(0, 1).map((u: any) => <UserCard key={u.mid} u={u} rel={rel} />)}
      {pgc.slice(0, 3).map((p: any) => <PgcCard key={p.season_id} p={p} />)}
    </div>}
    {!d!.hits.length && <p className={s.loose}>没有完全匹配“{q}”的内容，下面是相近的结果</p>}
    <VideoGrid items={videos} />
    {d!.pages > 1 && <More query={rest} />}
  </>
}

function Videos({ q, report }: { q: string; report: Report }) {
  const [f, setF] = useKept<Filters>('video', NO_FILTERS)
  const query = useTypeSearch(q, 'video', videoParams(f))
  const { items } = useItems(query, (x) => x.bvid, report)
  const set = (p: Partial<Filters>) => setF({ ...f, ...p })
  const zone = ZONES.find((z) => z.value === f.zone)
  const filtered = !!(f.duration || f.days || f.zone)
  return <>
    <div className={s.bar}>
      <Segmented value={f.order} options={ORDERS} onChange={(order) => set({ order })} />
      <span className={s.sep} />
      <Select value={f.duration} options={DURATIONS} onChange={(duration) => set({ duration })} />
      <Select value={f.days} options={DAYS} onChange={(days) => set({ days })} />
      <Select value={f.zone} options={[{ value: 0, label: '全部分区' }, ...ZONES]} onChange={(zone) => set({ zone, sub: 0 })} />
      {zone && <Select value={f.sub} options={[{ value: 0, label: `全部${zone.label}` }, ...zone.subs]} onChange={(sub) => set({ sub })} />}
      {filtered && <Button kind="ghost" onClick={() => set({ duration: 0, days: 0, zone: 0, sub: 0 })}>清除筛选</Button>}
    </div>
    {query.isPending ? <VideoGrid items={[]} loading={18} />
      : query.isError && !query.data ? <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        : !items.length && !query.hasNextPage ? <NoResult title="没有符合条件的视频" hint={filtered ? '放宽一点筛选条件试试。' : '换个词，或者少打几个字试试。'}>
          {!!f.duration && <Button onClick={() => set({ duration: 0 })}>不限时长</Button>}
          {!!f.days && <Button onClick={() => set({ days: 0 })}>不限时间</Button>}
          {!!f.zone && <Button onClick={() => set({ zone: 0, sub: 0 })}>全部分区</Button>}
          {filtered && <Button kind="primary" onClick={() => setF({ ...NO_FILTERS, order: f.order })}>清除全部筛选</Button>}
        </NoResult>
          : <Results stale={query.isPlaceholderData}><VideoGrid items={items.map(toVideo)} /><More query={query} /></Results>}
  </>
}

interface TabProps { q: string; go(t: SearchType): void; report: Report }

function Pgc({ q, type, go, report, matched }: TabProps & { type: 'media_bangumi' | 'media_ft'; matched: any[] }) {
  const query = useTypeSearch(q, type, {})
  const found = useItems(query, (x) => x.season_id, report)
  const items = found.items.length ? found.items : matched
  const what = type === 'media_ft' ? '影视' : '番剧'
  if (query.isPending) return <VideoGrid items={[]} loading={6} />
  if (query.isError && !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  if (!items.length) return <NoResult title={`没有相关${what}`} hint="可能没有收录，或者所在地区看不到。">{seeVideos(go)}</NoResult>
  return <><div className={s.pgcs}>{items.map((p) => <PgcCard key={p.season_id} p={p} />)}</div><More query={query} /></>
}

function Live({ q, go, report }: TabProps) {
  const [order, setOrder] = useKept('liveOrder', 'online')
  const query = useTypeSearch(q, 'live_room', { order })
  const { items } = useItems(query, (x) => x.roomid, report)
  return <>
    <div className={s.bar}><Segmented value={order} options={LIVE_ORDERS} onChange={(v) => setOrder(v)} /></div>
    {query.isPending ? <VideoGrid items={[]} loading={12} />
      : query.isError && !query.data ? <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        : !items.length ? <NoResult title="现在没有相关直播" hint="等主播开播，或者先看看视频。">{seeVideos(go)}</NoResult>
          : <Results stale={query.isPlaceholderData}><VideoGrid items={items.map(toRoom)} /><More query={query} /></Results>}
  </>
}

function Users({ q, go, report }: TabProps) {
  const [order, setOrder] = useKept('userOrder', '')
  const [only, setOnly] = useKept('userType', 0)
  const query = useTypeSearch(q, 'bili_user', { order: order.slice(0, -1) || undefined, order_sort: order ? Number(order.slice(-1)) : undefined, user_type: only || undefined })
  const { items } = useItems(query, (x) => x.mid, report)
  return <>
    <div className={s.bar}>
      <Select value={order} options={USER_ORDERS} onChange={(v) => setOrder(v)} />
      <Select value={only} options={[{ value: 0, label: '全部用户' }, { value: 1, label: 'UP 主' }, { value: 3, label: '认证账号' }, { value: 2, label: '普通用户' }]} onChange={(v) => setOnly(v)} />
    </div>
    {query.isPending ? <div className={s.users}>{Array.from({ length: 6 }, (_, i) => <UserSkeleton key={i} />)}</div>
      : query.isError && !query.data ? <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        : !items.length ? <NoResult title="没有找到这样的 UP 主" hint={only ? '放宽用户类型试试。' : '换个词试试。'}>{only ? <Button kind="primary" onClick={() => setOnly(0)}>看全部用户</Button> : seeVideos(go)}</NoResult>
          : <Results stale={query.isPlaceholderData}><div className={s.users}>{(query.data?.pages ?? []).map((p, i) => <UserPage key={i} items={items.filter((u) => p.items.includes(u))} />)}</div><More query={query} /></Results>}
  </>
}
/** 一页查一次关注关系；display: contents 让卡片仍排在同一个网格里 */
function UserPage({ items }: { items: any[] }) {
  const rel = useRelations(items.map((u) => u.mid))
  return <div style={{ display: 'contents' }}>{items.map((u) => <UserCard key={u.mid} u={u} rel={rel} />)}</div>
}

function Articles({ q, go, report }: TabProps) {
  const [order, setOrder] = useKept('articleOrder', 'totalrank')
  const [category, setCategory] = useKept('articleCategory', 0)
  const query = useTypeSearch(q, 'article', { order, category_id: category })
  const { items } = useItems(query, (x) => x.id, report)
  return <>
    <div className={s.bar}>
      <Segmented value={order} options={ARTICLE_ORDERS} onChange={(v) => setOrder(v)} />
      <Select value={category} options={CATEGORIES} onChange={(v) => setCategory(v)} />
    </div>
    {query.isPending ? <div className={s.articles}>{Array.from({ length: 8 }, (_, i) => <ArticleSkeleton key={i} />)}</div>
      : query.isError && !query.data ? <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        : !items.length ? <NoResult title="没有相关专栏" hint={category ? '换成全部分类试试。' : '换个词试试。'}>{category ? <Button kind="primary" onClick={() => setCategory(0)}>看全部分类</Button> : seeVideos(go)}</NoResult>
          : <Results stale={query.isPlaceholderData}><div className={s.articles}>{items.map((a) => <ArticleCard key={a.id} a={a} />)}</div><More query={query} /></Results>}
  </>
}
