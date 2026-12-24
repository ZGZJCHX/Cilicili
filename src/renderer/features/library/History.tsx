import { useMemo, useState } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { A, api } from '@/lib/api'
import { useMe } from '@/lib/me'
import { nav } from '@/lib/nav'
import { resolveLink } from '@/lib/link'
import type { VideoItem } from '@/lib/types'
import { Button, Empty, ErrorState, LoadMore, Page, SearchInput, Segmented, Select, Switch, VideoCard, VideoGrid, confirm, toast, toastError } from '@/ui'
import { ActionBar, Cell, Grid, Head, SelectButton, useSelection } from './parts'
import { chunk, removeNow, removeUndoable, useHidden, type Removal } from './store'
import s from './library.module.css'

export interface HistoryItem {
  title: string; cover: string; covers: string[] | null; uri: string
  history: { oid: number; epid: number; bvid: string; page: number; cid: number; business: string; dt: number }
  author_name: string; author_mid: number; author_face: string
  view_at: number; progress: number; duration: number; badge: string; show_title: string; kid: number; live_status: number
}
type Kind = 'all' | 'video' | 'pgc' | 'live' | 'article'
const KINDS: { value: Kind; label: string }[] = [{ value: 'all', label: '全部' }, { value: 'video', label: '视频' }, { value: 'pgc', label: '番剧' }, { value: 'live', label: '直播' }, { value: 'article', label: '专栏' }]
const DEVICES = [{ value: 0, label: '全部' }, { value: 1, label: '电脑' }, { value: 2, label: '手机' }, { value: 3, label: '平板' }, { value: 4, label: '电视' }]
/** 接口里番剧混在视频里，要自己分 */
const business = (k: Kind) => (k === 'video' || k === 'pgc' ? 'archive' : k)
const fits = (k: Kind, i: HistoryItem) => (k === 'pgc' ? i.history.business === 'pgc' : k === 'video' ? i.history.business !== 'pgc' : true)
const CLEAR: Record<Kind, string[]> = { all: [''], video: ['archive', 'cheese'], pgc: ['pgc'], live: ['live'], article: ['article', 'article-list'] }
const keyOf = (i: HistoryItem) => `${i.history.business}_${i.kid}`
const CACHE = ['library', 'history', 'list']

export function toVideo(i: HistoryItem): VideoItem {
  const h = i.history, b = h.business
  const v: VideoItem = { key: keyOf(i), bvid: h.bvid, cid: h.cid, title: i.title, cover: i.cover || i.covers?.[0] || '', duration: i.duration || undefined, progress: i.progress || undefined, when: timeOf(i.view_at), author: i.author_name ? { mid: i.author_mid, name: i.author_name, face: i.author_face } : undefined }
  if (b === 'pgc') return { ...v, title: i.show_title ? `${i.title}　${i.show_title}` : i.title, badge: i.badge || '番剧', route: { name: 'season', params: h.epid ? { epId: h.epid } : { seasonId: i.kid } } }
  if (b === 'live') return { ...v, badge: i.live_status ? '直播中' : '未开播', duration: undefined, progress: undefined, route: { name: 'room', params: { id: h.oid } } }
  if (b === 'article' || b === 'article-list') return { ...v, badge: '专栏', duration: undefined, progress: undefined, route: resolveLink(i.uri) ?? { name: 'article', params: { cvid: h.cid || h.oid } } }
  if (b === 'cheese') return { ...v, badge: '课程', route: { name: 'web', params: { url: i.uri, title: i.title } } }
  return { ...v, cid: h.cid || undefined }
}
/** 日期在分组标题上，卡片只写几点看的 */
const timeOf = (sec: number) => new Date(sec * 1000).toTimeString().slice(0, 5)
function dayOf(sec: number) {
  const d = new Date(sec * 1000), now = new Date()
  if (d.toDateString() === now.toDateString()) return '今天'
  if (d.toDateString() === new Date(now.getTime() - 86400e3).toDateString()) return '昨天'
  return (d.getFullYear() === now.getFullYear() ? '' : `${d.getFullYear()}年`) + `${d.getMonth() + 1}月${d.getDate()}日`
}

export function History() {
  const me = useMe()
  const [kind, setKind] = useState<Kind>('all'), [device, setDevice] = useState(0), [q, setQ] = useState('')
  const qc = useQueryClient(), hidden = useHidden((x) => x.keys)
  const searching = !!q || !!device
  const query = useInfiniteQuery({
    queryKey: [...CACHE, business(kind), q, device],
    initialPageParam: null as any,
    queryFn: async ({ pageParam }) => {
      if (searching) {
        const pn: number = pageParam ?? 1
        const d = await api.get(A + '/x/web-interface/history/search', { pn, keyword: q, business: business(kind), device_type: device })
        return { list: (d.list ?? []) as HistoryItem[], next: d.has_more ? pn + 1 : undefined }
      }
      const d = await api.get(A + '/x/web-interface/history/cursor', { ps: 20, type: business(kind), ...(pageParam && { max: pageParam.max, view_at: pageParam.view_at, business: pageParam.business }) })
      return { list: (d.list ?? []) as HistoryItem[], next: d.list?.length ? d.cursor : undefined }
    },
    getNextPageParam: (p) => p.next,
  })
  const pages = query.data?.pages ?? []
  const items = useMemo(() => {
    const seen = new Set<string>()
    return pages.flatMap((p) => p.list).filter((i) => fits(kind, i) && !seen.has(keyOf(i)) && seen.add(keyOf(i)))
  }, [pages, kind]).filter((i) => !hidden.has('h:' + keyOf(i)))
  const groups = new Map<string, HistoryItem[]>()
  for (const i of items) { const d = dayOf(i.view_at); (groups.get(d) ?? groups.set(d, []).get(d)!).push(i) }
  const sel = useSelection(items.map(keyOf))

  // 番剧要靠本地过滤；连着很多页都没有时停下来，让用户决定要不要继续
  const [allow, setAllow] = useState(10)
  let dry = 0
  for (let n = pages.length - 1; n >= 0 && !pages[n].list.some((i) => fits(kind, i)); n--) dry++
  const stalled = dry >= allow && query.hasNextPage

  const shadow = useQuery({ queryKey: ['library', 'history', 'shadow'], queryFn: () => api.get<boolean>(A + '/x/v2/history/shadow') })
  const setPaused = (v: boolean) => {
    const key = ['library', 'history', 'shadow']
    qc.setQueryData(key, v)
    api.post(A + '/x/v2/history/shadow/set', { switch: v }).then(() => toast(v ? '已暂停记录观看历史' : '已恢复记录'), (e) => { qc.setQueryData(key, !v); toastError(e) })
  }
  const removal = (keys: string[]): Removal => ({
    keys: keys.map((k) => 'h:' + k), cache: CACHE,
    commit: async () => { for (const c of chunk(keys, 100)) await api.post(A + '/x/v2/history/delete', { kid: c.join(',') }) },
    prune: (p) => ({ ...p, list: p.list.filter((i: HistoryItem) => !keys.includes(keyOf(i))) }),
  })
  const removeSelected = async () => {
    const keys = sel.picked
    if (!(await confirm({ title: `删除这 ${keys.length} 条历史？`, body: '删除后无法恢复。', ok: '删除', danger: true }))) return
    sel.exit(); void removeNow(removal(keys))
  }
  const label = kind === 'all' ? '' : KINDS.find((k) => k.value === kind)!.label
  const clear = async () => {
    if (!(await confirm({ title: `清空全部${label}历史？`, body: '所有设备上的记录都会清掉，无法恢复。', ok: '清空', danger: true }))) return
    try {
      for (const b of CLEAR[kind]) await api.post(A + '/x/v2/history/clear', { business: b })
      await qc.resetQueries({ queryKey: CACHE }); toast('已清空')
    } catch (e) { toastError(e) }
  }

  if (me && !me.isLogin) return <Page><Empty title="登录后才能看历史"><Button kind="primary" onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></Empty></Page>
  return <>
    <Page>
      <Head>
        <Segmented value={kind} options={KINDS} onChange={(v) => { sel.exit(); setAllow(10); setKind(v) }} />
        <Select label="设备" value={device} options={DEVICES} onChange={(v) => setDevice(v)} />
        <SearchInput className={s.search} placeholder="搜索历史标题或 UP 主" defaultValue={q} onSearch={setQ} live />
        <div className={s.end}>
        <label className={s.switch}>暂停记录<Switch label="暂停记录观看历史" on={!!shadow.data} onChange={setPaused} /></label>
        <Button kind="ghost" icon={<Trash2 size={16} />} onClick={clear}>清空{label}</Button>
        <SelectButton sel={sel} />
        </div>
      </Head>
      {shadow.data === true && <p className={s.note}>记录已暂停，现在看过的内容不会出现在这里。</p>}
      {query.isPending ? <VideoGrid items={[]} loading={15} />
        : query.isError && !pages.length ? <ErrorState error={query.error} onRetry={() => query.refetch()} />
        : <>
          {[...groups].map(([day, list]) => <section key={day} className={s.group}>
            <h2>{day}<small className="num">{list.length}</small></h2>
            <Grid min={272}>{list.map((i) => <Cell key={keyOf(i)} sel={sel} id={keyOf(i)} label={i.title} dim={i.progress === -1}>
              <VideoCard v={toVideo(i)} menu={[{ label: '从历史中删除', icon: <Trash2 size={16} />, danger: true, onClick: () => removeUndoable('已从历史中删除', removal([keyOf(i)])) }]} />
            </Cell>)}</Grid>
          </section>)}
          {!items.length && !query.hasNextPage && <Empty title={searching ? '没有找到匹配的记录' : `还没有${label}观看记录`}>{searching ? <p>换个关键词，或把设备改回全部。</p> : <Button onClick={() => nav.go('home')}>去首页看看</Button>}</Empty>}
          {stalled ? <div className={s.stall}>最近的记录里没有更多{label}了 <Button small onClick={() => setAllow(dry + 10)}>继续往前找</Button></div>
            : <LoadMore more={query.hasNextPage} busy={query.isFetchingNextPage} error={query.isError ? query.error : undefined} onLoad={() => query.fetchNextPage()} endText={items.length ? '到底了' : ''} />}
        </>}
    </Page>
    <ActionBar sel={sel}><Button small kind="danger" icon={<Trash2 size={14} />} onClick={removeSelected}>删除</Button></ActionBar>
  </>
}
