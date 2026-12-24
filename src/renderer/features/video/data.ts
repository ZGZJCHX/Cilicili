/** 视频详情的类型、查询、播放列表。接口见 docs/api/video.md */
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { A, ApiError, api } from '@/lib/api'
import { queryClient } from '@/lib/query'
import { isIdle } from '@/lib/idle'
import type { PlayTarget } from '@/lib/player-bus'
import type { VideoItem } from '@/lib/types'
import { toast, toastError } from '@/ui'

export interface Stat { view: number; danmaku: number; reply: number; favorite: number; coin: number; share: number; like: number }
export interface Dim { width: number; height: number; rotate: number }
export interface PagePart { cid: number; page: number; part: string; duration: number; dimension?: Dim }
export interface Episode { id: number; aid: number; bvid: string; cid: number; title: string; arc: { pic: string; duration: number }; page?: PagePart; pages?: PagePart[] }
export interface Season { id: number; title: string; ep_count: number; sections: { id: number; title: string; episodes: Episode[] }[] }
export interface Staff { mid: number; title: string; name: string; face: string; follower: number }
export interface View {
  bvid: string; aid: number; cid: number; copyright: number; pic: string; title: string; pubdate: number; duration: number
  desc: string; desc_v2: { raw_text: string; type: number; biz_id: number }[] | null
  owner: { mid: number; name: string; face: string }; stat: Stat; pages: PagePart[]; staff?: Staff[]
  rights: { is_stein_gate: number; is_cooperation: number; no_reprint: number }
  argue_info?: { argue_msg: string; argue_link: string }
  honor_reply?: { honor?: { type: number; desc: string }[] }
  ugc_season?: Season; is_upower_exclusive?: boolean; is_upower_play?: boolean; is_upower_preview?: boolean; redirect_url?: string; dimension?: Dim
}
export interface Tag { tag_id: number; tag_name: string; tag_type: string; jump_url: string }
interface Related { aid: number; bvid: string; cid: number; pic: string; title: string; duration: number; pubdate: number; owner: View['owner']; stat: Stat }
export interface Detail {
  View: View; Tags: Tag[] | null; Related: Related[] | null
  Card: { card: { mid: string; name: string; face: string; sign: string; official_verify?: { type: number; desc: string } }; following: boolean; follower: number }
}
export interface Relation { attention: boolean; favorite: boolean; season_fav: boolean; like: boolean; coin: number }

export const detailQuery = (bvid: string) => ({ queryKey: ['video', bvid], queryFn: () => api.get<Detail>(A + '/x/web-interface/wbi/view/detail', { bvid, need_elec: 0 }, { wbi: true }), staleTime: 5 * 60e3 })
export const relationQuery = (bvid: string) => ({ queryKey: ['video-rel', bvid], queryFn: () => api.get<Relation>(A + '/x/web-interface/archive/relation', { bvid }), staleTime: 60e3 })
export const prefetch = (bvid: string) => (isIdle() ? Promise.resolve() : queryClient.prefetchQuery(detailQuery(bvid)))

export const patchRelation = (bvid: string, p: Partial<Relation>) => queryClient.setQueryData<Relation>(['video-rel', bvid], (r) => (r ? { ...r, ...p } : r))
export const patchStat = (bvid: string, d: Partial<Stat>) => queryClient.setQueryData<Detail>(['video', bvid], (x) => {
  if (!x) return x
  const stat = { ...x.View.stat }
  for (const k of Object.keys(d) as (keyof Stat)[]) stat[k] = Math.max(0, stat[k] + d[k]!)
  return { ...x, View: { ...x.View, stat } }
})
/** 本次运行里加进稍后再看的视频，按钮据此变对勾 */
export const useLater = create<Record<string, boolean>>(() => ({}))
/** 投币、三连等可能触发人机验证，客户端里没法完成 */
export const fail = (e: unknown) => (e instanceof ApiError && e.code === -401 ? toast('B 站要求验证，请到网页端操作一次', { bad: true }) : toastError(e))
export const webUrl = (bvid: string, p = 1) => `https://www.bilibili.com/video/${bvid}${p > 1 ? `?p=${p}` : ''}`

/** 播放列表里的一项：某个稿件的某一P */
export interface PlayItem { bvid: string; aid: number; cid: number; title: string; cover: string; duration: number; page: number }
export type Row = { kind: 'section'; key: string; title: string; count: number } | ({ kind: 'ep' | 'page'; key: string; no: number; label: string; parts: number } & PlayItem)

/** rows 给选集列表显示，list 是连播顺序 */
export function buildPlaylist(v: View): { rows: Row[]; list: PlayItem[]; season: Season | null } {
  const rows: Row[] = [], list: PlayItem[] = []
  const season = v.ugc_season?.sections.some((s) => s.episodes.some((e) => e.bvid === v.bvid)) ? v.ugc_season : null
  const own = v.pages.map((p): PlayItem => ({ bvid: v.bvid, aid: v.aid, cid: p.cid, title: v.title, cover: v.pic, duration: p.duration, page: p.page }))
  const partRows = () => own.forEach((p, i) => rows.push({ kind: 'page', key: 'p' + p.cid, no: i + 1, label: v.pages[i].part || `P${i + 1}`, parts: 1, ...p }))
  if (!season) { list.push(...own); if (own.length > 1) partRows(); return { rows, list, season } }
  for (const sec of season.sections) {
    if (season.sections.length > 1) rows.push({ kind: 'section', key: 's' + sec.id, title: sec.title, count: sec.episodes.length })
    sec.episodes.forEach((e, i) => {
      const mine = e.bvid === v.bvid
      const parts = mine ? own : (e.pages?.length ? e.pages : [{ cid: e.cid, page: 1, part: '', duration: e.arc.duration }]).map((p): PlayItem => ({ bvid: e.bvid, aid: e.aid, cid: p.cid, title: e.title, cover: e.arc.pic, duration: p.duration, page: p.page }))
      if (!parts.length) return
      rows.push({ kind: 'ep', key: 'e' + e.id, no: i + 1, label: e.title, ...parts[0], parts: parts.length, duration: e.arc.duration || parts[0].duration })
      if (mine && own.length > 1) partRows()
      list.push(...parts)
    })
  }
  return { rows, list, season }
}
export function makeTarget(list: PlayItem[], i: number, author: string, start?: number): PlayTarget {
  const x = list[i]
  const step = (n: number) => (list[n] ? async () => {
    // 先把下一个视频的详情取好，页面跟着切换时不会闪骨架
    if (list[n].bvid !== x.bvid) await Promise.race([prefetch(list[n].bvid), new Promise((r) => setTimeout(r, 1500))])
    return makeTarget(list, n, author)
  } : undefined)
  return { kind: 'video', bvid: x.bvid, aid: x.aid, cid: x.cid, title: x.title, cover: x.cover, author, duration: x.duration, start, route: { name: 'video', params: { bvid: x.bvid, cid: x.cid } }, next: step(i + 1), prev: step(i - 1) }
}
export const toItem = (r: Related): VideoItem => ({ bvid: r.bvid, aid: r.aid, cid: r.cid, title: r.title, cover: r.pic, duration: r.duration, pubdate: r.pubdate, author: { mid: r.owner.mid, name: r.owner.name, face: r.owner.face }, view: r.stat.view, danmaku: r.stat.danmaku })

/** 元素内容是否被截断（决定要不要显示"展开"） */
export function useOverflow(el: HTMLElement | null, dep: unknown, open: boolean) {
  const [over, set] = useState(false)
  useEffect(() => {
    if (!el || open) return
    const f = () => set(el.scrollHeight > el.clientHeight + 2) /* 只看高度：行首标点收半字时 scrollWidth 会虚高 */
    f(); const ro = new ResizeObserver(f); ro.observe(el); return () => ro.disconnect()
  }, [el, dep, open])
  return over
}
