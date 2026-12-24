import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import type { RichContent } from '@/features/comments/RichText'
import { A, M, api } from '@/lib/api'
import { nav, useNav } from '@/lib/nav'
import { confirm, toast, toastError } from '@/ui'

export interface Arc { bvid: string; aid: number; title: string; cover: string; reply: number; danmaku: number; ptime: number }
/** 我的已通过稿件，左侧筛选栏用 */
export function useArcs() {
  const q = useInfiniteQuery({
    queryKey: ['cc', 'arcs'], initialPageParam: 1, staleTime: 5 * 60e3,
    queryFn: ({ pageParam }) => api.get(M + '/x/web/archives', { status: 'pubed', pn: pageParam, ps: 20 }, { referer: M + '/' }),
    getNextPageParam: (last: any) => (last.page.pn * last.page.ps < last.page.count ? last.page.pn + 1 : undefined),
  })
  const arcs: Arc[] = q.data?.pages.flatMap((p: any) => (p.arc_audits ?? []).map((a: any) => ({ bvid: a.Archive.bvid, aid: a.Archive.aid, title: a.Archive.title, cover: a.Archive.cover, reply: a.stat.reply, danmaku: a.stat.danmaku, ptime: a.Archive.ptime }))) ?? []
  return { q, arcs }
}

/** 选中的稿件：跟着路由参数走；在创作中心里点选会写回路由 */
export function useBvid(prop: string | undefined, tab: 'comments' | 'danmaku') {
  const [st, set] = useState({ prop, v: prop })
  if (st.prop !== prop) set({ prop, v: prop })
  const pick = (v: string | undefined) => {
    set({ prop, v })
    const { stack, index } = useNav.getState()
    if (stack[index].route.name === 'creator') nav.replace('creator', { tab, bvid: v })
  }
  return [st.prop !== prop ? prop : st.v, pick] as const
}

export async function block(mid: number, name: string) {
  if (!(await confirm({ title: `拉黑 ${name}？`, body: '对方将不能再评论和发弹幕，可以在黑名单里解除。', ok: '拉黑', danger: true }))) return
  try { await api.post(A + '/x/relation/modify', { fid: mid, act: 5, re_src: 11 }); toast(`已拉黑 ${name}`) } catch (e) { toastError(e) }
}

/** 页面上有弹窗、菜单，或正在输入时，不响应单键快捷键 */
export const typing = (e: KeyboardEvent) => e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !!(e.target as HTMLElement).closest?.('input:not([type="checkbox"]),textarea,select,[contenteditable="true"],[role="menu"],[role="dialog"]') || !!document.querySelector('[role="dialog"][aria-modal],[role="menu"]')

/** 图文动态 / 动态评论区对应的动态：id、正文开头、首图。评论区 id 不会变，查一次一直用 */
export const postQuery = (type: number, oid: string) => ({
  queryKey: ['cc', 'post', type, oid], staleTime: Infinity, gcTime: 30 * 60e3,
  queryFn: async () => {
    const d = await api.get(A + '/x/polymer/web-dynamic/v1/detail', { ...(type === 11 ? { rid: oid, type: 2 } : { id: oid }), features: 'itemOpusStyle' })
    const m = d.item.modules.module_dynamic, o = m?.major?.opus
    return { id: String(d.item.id_str), text: String(o?.title || o?.summary?.text || m?.desc?.text || '').replace(/\[[^\[\]]{1,20}\]/g, '').slice(0, 80), pic: (o?.pics?.[0]?.url ?? m?.major?.draw?.items?.[0]?.src) as string | undefined }
  },
})
export const usePost = (type: number, oid: string) => useQuery({ ...postQuery(type, oid), enabled: type === 11 || type === 17, retry: false }).data

/** 创作中心的评论接口不带表情地址，[微笑] 这类要自己对一遍表情包（和输入框的表情面板共用缓存） */
export type Emotes = Map<string, { url: string; meta?: { size?: number } }>
export function useEmotes(): Emotes {
  const { data } = useQuery({ queryKey: ['reply-emotes'], queryFn: () => api.get(A + '/x/emote/user/panel/web', { business: 'reply' }), staleTime: 30 * 60e3 })
  return useMemo(() => new Map((data?.packages ?? []).flatMap((p: any) => (p.type === 4 ? [] : p.emote ?? [])).map((e: any) => [e.text, e])), [data])
}
export function withEmotes(c: RichContent, all: Emotes): RichContent {
  const hit = (c.message.match(/\[[^[\]]{1,40}\]/g) ?? []).filter((k) => all.has(k) && !c.emote?.[k])
  return hit.length ? { ...c, emote: { ...c.emote, ...Object.fromEntries(hit.map((k) => [k, all.get(k)!])) } } : c
}
