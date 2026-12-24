/** 空间页的数据类型、接口地址和到 VideoItem 的转换 */
import { useEffect, useRef, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { A, ApiError, api } from '@/lib/api'
import type { VideoItem } from '@/lib/types'

export { A, api, ApiError }
export const FEATURES = 'itemOpusStyle,listOnlyfans,opusBigCover,onlyfansVote,forwardListHidden,decorationCard,commentsNewVersion,onlyfansAssetsV2,ugcDelete,onlyfansQaCard'
export const https = (u?: string) => (!u ? '' : u.startsWith('//') ? 'https:' + u : u.replace(/^http:/, 'https:'))

const num = (v: unknown) => (typeof v === 'number' ? v : undefined)
const secs = (s: string) => String(s ?? '').split(':').reduce((a, b) => a * 60 + Number(b), 0)

/** 投稿搜索结果 */
export const fromSearch = (v: any, owner: number): VideoItem => ({
  bvid: v.bvid, aid: v.aid, title: v.title, cover: v.pic, duration: secs(v.length), view: num(v.play), danmaku: v.video_review, pubdate: v.created,
  badge: v.is_charging_arc ? '充电专属' : v.is_union_video ? '合作' : v.is_live_playback ? '直播回放' : undefined,
  author: v.mid && v.mid !== owner ? { mid: v.mid, name: v.author } : undefined,
})
/** 合集、系列、置顶、代表作 */
export const fromArchive = (v: any): VideoItem => ({ bvid: v.bvid, aid: v.aid, cid: v.cid, title: v.title, cover: v.pic, duration: v.duration, view: v.stat?.view, danmaku: v.stat?.danmaku, pubdate: v.pubdate })

export interface Coll { kind: 's' | 'r'; id: number; title: string; desc: string; cover: string; total: number; time: number; videos: VideoItem[] }
export function toColls(lists: any): Coll[] {
  const one = (kind: 's' | 'r') => (x: any): Coll => ({
    kind, id: kind === 's' ? x.meta.season_id : x.meta.series_id, title: x.meta.title ?? x.meta.name, desc: x.meta.description ?? '',
    cover: x.meta.cover || x.archives?.[0]?.pic || '', total: x.meta.total, time: x.meta.ptime ?? x.meta.last_update_ts ?? x.meta.mtime ?? 0,
    videos: (x.archives ?? []).map(fromArchive),
  })
  return [...(lists?.seasons_list ?? []).map(one('s')), ...(lists?.series_list ?? []).map(one('r'))].filter((c) => c.total > 0)
}

/** 合集/系列的一页内容 */
export async function collPage(mid: number, kind: 's' | 'r', id: number, pn: number, reverse: boolean, me: number) {
  if (kind === 's') {
    const d = await api.get(A + '/x/polymer/web-space/seasons_archives_list', { mid, season_id: id, sort_reverse: reverse, page_num: pn, page_size: 30 }, { wbi: true })
    return { videos: (d?.archives ?? []).map(fromArchive) as VideoItem[], total: d?.page?.total ?? 0, meta: d?.meta }
  }
  const d = await api.get(A + '/x/series/archives', { mid, series_id: id, only_normal: true, sort: reverse ? 'asc' : 'desc', pn, ps: 30, current_mid: me || undefined })
  return { videos: (d?.archives ?? []).map(fromArchive) as VideoItem[], total: d?.page?.total ?? 0, meta: undefined as any }
}
/** 播放全部要整份列表；上限 600 条 */
export async function collAll(mid: number, kind: 's' | 'r', id: number, reverse: boolean, me: number) {
  const out: VideoItem[] = []
  for (let pn = 1; pn <= 20; pn++) {
    const p = await collPage(mid, kind, id, pn, reverse, me)
    out.push(...p.videos)
    if (!p.videos.length || out.length >= p.total) break
  }
  return out
}

/** 页码分页的无限列表。page 返回本页条目和是否还有 */
export function usePaged<T>(key: unknown[], page: (pn: number) => Promise<{ items: T[]; more: boolean; total?: number; extra?: any }>, enabled = true) {
  const q = useInfiniteQuery({ queryKey: key, enabled, initialPageParam: 1, queryFn: ({ pageParam }) => page(pageParam), getNextPageParam: (last, all) => (last.more ? all.length + 1 : undefined) })
  return { ...q, items: q.data?.pages.flatMap((p) => p.items) ?? [], total: q.data?.pages[0]?.total, extra: q.data?.pages[0]?.extra }
}

/** 一行能放几张卡片，用来让区块刚好占满整行 */
export function useCols(min: number, gap = 20) {
  const ref = useRef<HTMLDivElement>(null)
  const [cols, set] = useState(4)
  useEffect(() => {
    const e = ref.current
    if (!e) return
    const ro = new ResizeObserver(() => e.clientWidth && set(Math.max(1, Math.floor((e.clientWidth + gap) / (min + gap)))))
    ro.observe(e)
    return () => ro.disconnect()
  }, [min, gap])
  return [ref, cols] as const
}
