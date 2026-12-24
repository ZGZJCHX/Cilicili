/** 关注页的数据：动态流、新动态轮询、观看进度、本地偏好 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { useInfiniteQuery, useQuery, type InfiniteData } from '@tanstack/react-query'
import { A, api } from '@/lib/api'
import { queryClient } from '@/lib/query'
import { every } from '@/lib/idle'
import { isShown, setShown, useShown, withShown } from '@/lib/hidden'
import { pinsApi, usePins, type Pin } from '@/lib/pins'
import type { VideoItem } from '@/lib/types'
import { toast, toastError } from '@/ui'

// ---------- 本地偏好 ----------
export type Tab = 'video' | 'all'
interface Prefs { tab: Tab; upTab: Tab }
export const usePrefs = create<Prefs & { ready: boolean }>(() => ({ ready: false, tab: 'video', upTab: 'video' }))
void window.bili.store.get<Prefs>('following').catch(() => null).then((p) => usePrefs.setState({ ...(p ?? {}), ready: true }))
export function setPrefs(patch: Partial<Prefs>) {
  usePrefs.setState(patch)
  const { tab, upTab } = usePrefs.getState()
  void window.bili.store.set('following', { tab, upTab })
}
export function hideUp(p: Pin) {
  const before = useShown.getState()
  if (!isShown(before, p.mid)) return
  setShown(withShown(before, [p], false))
  toast(`不再显示 ${p.name} 的更新`, { action: { label: '撤销', onClick: () => setShown(before) } })
}
export const togglePin = (p: Pin) => {
  const before = usePins.getState().pins, was = before.some((x) => x.mid === p.mid)
  pinsApi.toggle({ mid: p.mid, name: p.name, face: p.face })
  toast(was ? `已取消固定 ${p.name}` : `已把 ${p.name} 固定到侧栏`, { action: { label: '撤销', onClick: () => pinsApi.set(before) } })
}

// ---------- 动态流 ----------
const FEATURES = 'itemOpusStyle,listOnlyfans,opusBigCover,onlyfansVote,forwardListHidden,decorationCard,commentsNewVersion,onlyfansAssetsV2,ugcDelete,onlyfansQaCard'
const BASE = { features: FEATURES, timezone_offset: -480 }
const FEED = A + '/x/polymer/web-dynamic/v1/feed/'
export type FeedType = 'all' | 'video' | 'draw' | 'article' | 'pgc'
interface FeedPage { items: any[]; offset: string; has_more: boolean }
type Cursor = { page: number; offset: string }

const usable = (i: any) => i?.id_str && i.visible !== false && !/_(NONE|AD)$/.test(i.type) && i.modules?.module_author
export const authorOf = (i: any): Pin & { ts: number; person: boolean } => {
  const a = i.modules.module_author
  return { mid: Number(a.mid), name: a.name, face: a.face, ts: Number(a.pub_ts) || 0, person: a.type === 'AUTHOR_TYPE_NORMAL' }
}
async function getFeed(path: string, params: Record<string, unknown>, wbi = false): Promise<FeedPage> {
  const d = await api.get<FeedPage>(FEED + path, { ...params, ...BASE }, { wbi, referer: 'https://t.bilibili.com/' })
  const items = (d?.items ?? []).filter(usable)
  pinsApi.observe(items.map(authorOf).filter((a) => a.person))
  return { items, offset: d?.offset ?? '', has_more: !!d?.has_more && !!d.offset }
}
const feedPage = (type: FeedType, c: Cursor) => getFeed('all', { type, page: c.page, offset: c.offset || undefined })
const flat = (d?: InfiniteData<FeedPage>) => { const seen = new Set<string>(); return (d?.pages ?? []).flatMap((p) => p.items).filter((i) => !seen.has(i.id_str) && seen.add(i.id_str)) }
const next = (last: FeedPage, _: unknown, c: Cursor) => (last.has_more ? { page: c.page + 1, offset: last.offset } : undefined)

/** 全部关注的动态流。列表不会自己刷新，新内容由 fresh 提示、pull 插入 */
export function useFeed(type: FeedType) {
  const key = ['following', 'feed', type]
  const q = useInfiniteQuery({ queryKey: key, queryFn: ({ pageParam }) => feedPage(type, pageParam), initialPageParam: { page: 1, offset: '' } as Cursor, getNextPageParam: next, staleTime: Infinity })
  const items = useMemo(() => flat(q.data), [q.data])
  const [found, setFound] = useState<any[]>([])
  const [pulling, setPulling] = useState(false)
  const loaded = q.isSuccess
  // 官方的 update 计数接口总是返回 0，所以直接看第一页里有没有没见过的
  useEffect(() => {
    setFound([])
    if (!loaded) return
    let live = true
    const check = () => feedPage(type, { page: 1, offset: '' }).then((p) => live && setFound(p.items), () => {})
    if (Date.now() - (queryClient.getQueryState(key)?.dataUpdatedAt ?? 0) > 30e3) void check()
    const stop = every(60e3, () => void check())
    return () => { live = false; stop() }
  }, [type, loaded])
  const fresh = useMemo(() => { const have = new Set(items.map((i) => i.id_str)); return found.filter((i) => !have.has(i.id_str)) }, [found, items])
  const pull = useCallback(async () => {
    setPulling(true)
    try {
      const old = queryClient.getQueryData<InfiniteData<FeedPage, Cursor>>(key), have = new Set(flat(old).map((i) => i.id_str))
      const pages: FeedPage[] = [], params: Cursor[] = []
      let c: Cursor | undefined = { page: 1, offset: '' }, met = false
      while (c && !met && pages.length < 4) { const p: FeedPage = await feedPage(type, c); pages.push(p); params.push(c); met = p.items.some((i) => have.has(i.id_str)); c = next(p, null, c) }
      const added = pages.flatMap((p) => p.items).filter((i) => !have.has(i.id_str)).length
      // 离开太久、接不上旧列表时整个换掉，免得中间缺一段
      queryClient.setQueryData(key, met && old ? { pages: [{ ...pages[0], items: pages.flatMap((p) => p.items).filter((i) => !have.has(i.id_str)) }, ...old.pages], pageParams: [params[0], ...old.pageParams] } : { pages, pageParams: params })
      return added
    } catch (e) { toastError(e); return -1 } finally { setPulling(false) }
  }, [type])
  return { ...q, items, fresh, pull, pulling }
}

/** 某个 UP 的全部动态 */
export function useUpFeed(mid: number) {
  const q = useInfiniteQuery({ queryKey: ['following', 'space', mid], queryFn: ({ pageParam }) => getFeed('space', { host_mid: mid, offset: pageParam.offset || undefined }, true), initialPageParam: { page: 1, offset: '' } as Cursor, getNextPageParam: next, staleTime: 5 * 60e3 })
  return { ...q, items: useMemo(() => flat(q.data), [q.data]) }
}

// ---------- 门户：正在直播、常看 ----------
export interface Portal { live: { mid: number; name: string; face: string; room: number; title: string }[]; ups: (Pin & { fresh: boolean })[] }
export const usePortal = () => useQuery({
  queryKey: ['following', 'portal'], staleTime: 60e3, refetchInterval: 3 * 60e3,
  queryFn: async (): Promise<Portal> => {
    const d = await api.get(A + '/x/polymer/web-dynamic/v1/portal')
    return {
      live: (d?.live_users?.items ?? []).map((x: any) => ({ mid: Number(x.mid), name: x.uname, face: x.face, room: Number(x.room_id), title: x.title })),
      ups: (d?.up_list ?? []).map((x: any) => ({ mid: Number(x.mid), name: x.uname, face: x.face, fresh: !!x.has_update })),
    }
  },
})

// ---------- 看过的进度 ----------
/** 最近的历史：bvid → 已看秒数（-1 = 看完） */
export const useWatched = () => useQuery({
  queryKey: ['following', 'watched'], staleTime: 60e3,
  queryFn: async () => {
    const map: Record<string, number> = {}
    let cur: Record<string, unknown> = {}
    for (let i = 0; i < 6; i++) {
      const d = await api.get(A + '/x/web-interface/history/cursor', { type: 'archive', ps: 30, ...cur })
      for (const h of d?.list ?? []) if (h.history?.bvid) map[h.history.bvid] ??= h.progress
      if (!d?.list?.length) break
      cur = { max: d.cursor.max, view_at: d.cursor.view_at, business: d.cursor.business }
    }
    return map
  },
}).data

// ---------- 转成视频卡 ----------
export const toSeconds = (t: unknown) => String(t ?? '').split(':').reduce((s, x) => s * 60 + (Number(x) || 0), 0)
export const toNumber = (t: unknown) => { const m = /^([\d.]+)(万|亿)?$/.exec(String(t ?? '')); return m ? Math.round(+m[1] * (m[2] === '亿' ? 1e8 : m[2] ? 1e4 : 1)) : undefined }
export function feedVideo(i: any): VideoItem | null {
  const m = i.modules.module_dynamic?.major, v = m?.archive ?? m?.ugc_season, a = authorOf(i)
  if (!v?.bvid) return null
  const badge = v.badge?.text
  return { bvid: v.bvid, aid: Number(v.aid) || undefined, title: v.title, cover: v.cover, duration: toSeconds(v.duration_text), view: toNumber(v.stat?.play), danmaku: toNumber(v.stat?.danmaku), author: a, pubdate: a.ts, badge: /^(投稿视频|动态视频)$/.test(badge) ? undefined : badge }
}
export function dayOf(ts: number, now = Date.now()): '今天' | '昨天' | '更早' {
  const d = new Date(now); d.setHours(0, 0, 0, 0)
  const today = d.getTime() / 1000; d.setDate(d.getDate() - 1)
  return ts >= today ? '今天' : ts >= d.getTime() / 1000 ? '昨天' : '更早'
}
