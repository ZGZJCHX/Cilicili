/** 回复我的 / @我的 / 收到的赞 / 系统通知的数据 */
import { useEffect } from 'react'
import { useInfiniteQuery, type InfiniteData } from '@tanstack/react-query'
import { create } from 'zustand'
import { A, api } from '@/lib/api'
import { resolveLink, openLink } from '@/lib/link'
import { getMe } from '@/lib/me'
import { nav } from '@/lib/nav'
import { queryClient } from '@/lib/query'
import { useUnread } from '@/lib/unread'
import { toastError } from '@/ui'
import { beijing, commentRef } from './content'
import { setUnread } from './chat'

const base = { platform: 'web', build: 0, mobi_app: 'web' }
export interface FeedUser { mid: number; nickname: string; avatar: string; follow?: boolean }
export interface NoticeItem { type: string; business: string; business_id: number; subject_id: number; root_id: number; source_id: number; target_id: number; title: string; desc?: string; image: string; uri: string; native_uri?: string; source_content: string; target_reply_content?: string; root_reply_content?: string; hide_reply_button: boolean; hide_like_button?: boolean; like_state?: 0 | 1 }
/** 回复和 @ 统一成一条评论一行 */
export interface Row { key: string; /** 服务器上的通知 id，删除用 */ id: number; user: FeedUser; item: NoticeItem; time: number; /** 没能拆开的合并通知里还有几条 */ rest: number; pictures?: string[] }
export interface LikeItem { id: number; users: FeedUser[]; item: { item_id: number; type: string; business: string; title: string; desc: string; image: string; uri: string; native_uri?: string }; counts: number; like_time: number; notice_state: 0 | 1 }
export interface Sys { id: number; cursor_str: string; title: string; content: string; time_at: string; time: number; is_station: 0 | 1; card_link: string; card_cover: string }
interface Page<T> { items: T[]; next: unknown | null; seen: number }

/** 一条通知点开去哪里：能定位就带上评论 */
export function openTarget(i: { uri: string; native_uri?: string; root_id?: number; source_id?: number; item_id?: number; type?: string }) {
  const r = resolveLink(i.uri), reply = commentRef(i)
  if (r?.name === 'video') nav.go('video', { ...r.params, reply })
  else if (r?.name === 'dynamic') nav.go('dynamic', { ...r.params, reply })
  else if (r?.name === 'article') nav.go('article', { ...r.params, reply })
  else void openLink(i.uri)
}

// ---------- 合并通知拆成逐条 ----------
const split = new Map<string, Row[] | null>()
/** 服务器把同一个视频/动态下的多条新评论合成一条，只给最新那条。从评论区按时间倒着把其余的找回来 */
async function expand(row: Row, count: number): Promise<Row[]> {
  const { item } = row, key = `${row.id}:${item.source_id}:${count}`
  let out = split.get(key)
  if (out === undefined) {
    const { mid } = await getMe(), pick: any[] = []
    let found = false
    const take = (list: any[]) => { for (const c of list) { if (pick.length >= count) return; if (!found) { if (Number(c.rpid) !== item.source_id) continue; found = true } if (c.ctime <= row.time + 5 && c.mid !== mid) pick.push(c) } }
    try {
      if (item.type === 'reply') { // 同一楼里的多条回复：楼中楼按时间正序，从最后一页往前找
        const root = commentRef(item)?.root ?? item.source_id, get = (pn: number) => api.get(A + '/x/v2/reply/reply', { oid: item.subject_id, type: item.business_id, root, pn, ps: 20 })
        const first = await get(1), last = Math.max(1, Math.ceil((first?.page?.count ?? 0) / 20))
        for (let pn = last; pn >= Math.max(1, last - 4) && pick.length < count; pn--) take([...((pn === 1 ? first : await get(pn))?.replies ?? [])].reverse().filter((c) => !item.target_id || Number(c.parent) === item.target_id))
      } else {
        let next = 0
        for (let i = 0; i < 6 && pick.length < count; i++) {
          const d = await api.get(A + '/x/v2/reply/main', { oid: item.subject_id, type: item.business_id, mode: 2, next, ps: 30 })
          take(d?.replies ?? [])
          if (!d?.cursor || d.cursor.is_end) break
          next = d.cursor.next
        }
      }
    } catch { return [row] } // 临时失败不记，下次再试
    out = pick.length > 1 ? pick.map((c, i): Row => ({
      key: `${row.key}-${c.rpid}`, id: row.id, time: c.ctime, rest: i === pick.length - 1 ? count - pick.length : 0,
      user: { mid: c.mid, nickname: c.member?.uname ?? '', avatar: c.member?.avatar ?? '' },
      pictures: c.content?.pictures?.map((p: any) => p.img_src),
      item: { ...item, native_uri: undefined, source_id: Number(c.rpid), root_id: Number(c.root) || 0, source_content: c.content?.message ?? '', like_state: c.action === 1 ? 1 : 0 },
    })) : null
    split.set(key, out)
  }
  return out ?? [row]
}
async function loadNotices(kind: 'reply' | 'at', p: any): Promise<Page<Row>> {
  const at = kind === 'at', d = await api.get(A + '/x/msgfeed/' + kind, { ...base, ...(p ? { id: p.id, [at ? 'at_time' : 'reply_time']: p.time } : {}) })
  const items = await Promise.all((d?.items ?? []).map((x: any) => {
    const n = x.counts > 1 ? x.counts : 1, row: Row = { key: String(x.id), id: x.id, user: x.user, item: x.item, time: x.reply_time ?? x.at_time, rest: n - 1 }
    return n > 1 && !at ? expand(row, n) : [row]
  }))
  const c = d?.cursor
  return { items: items.flat().sort((a, b) => b.time - a.time), next: c && !c.is_end ? c : null, seen: d?.last_view_at ?? 0 }
}
async function loadLikes(p: any): Promise<Page<LikeItem & { fresh?: boolean }>> {
  const d = await api.get(A + '/x/msgfeed/like', { ...base, ...(p ? { id: p.id, like_time: p.time } : {}) })
  const fresh: LikeItem[] = p ? [] : d?.latest?.items ?? [], ids = new Set(fresh.map((x) => x.id)), c = d?.total?.cursor
  return { items: [...fresh.map((x) => ({ ...x, fresh: true })), ...(d?.total?.items ?? []).filter((x: LikeItem) => !ids.has(x.id))], next: c && !c.is_end ? c : null, seen: 0 }
}
const S = 'https://message.bilibili.com/x/sys-msg/', sysBase = { build: 0, mobi_app: 'web' }, REF = { referer: 'https://message.bilibili.com/' }
async function loadSys(p: any): Promise<Page<Sys>> {
  let raw: any[]
  if (p) raw = (await api.get(S + 'query_notify_list', { cursor: p, data_type: 1, ...sysBase }, REF)) ?? []
  else {
    const [a, b] = await Promise.all([api.get(S + 'query_unified_notify', { page_size: 10, ...sysBase }, REF), api.get(S + 'query_user_notify', { page_size: 20, ...sysBase }, REF)])
    raw = [...(a?.system_notify_list ?? []), ...(b?.system_notify_list ?? [])]
  }
  const items: Sys[] = raw.map((x) => ({ ...x, time: beijing(x.time_at) })).sort((a, b) => (BigInt(b.cursor_str) > BigInt(a.cursor_str) ? 1 : -1))
  return { items, next: items.at(-1)?.cursor_str ?? null, seen: 0 }
}
type Data = { reply: Row; at: Row; like: LikeItem & { fresh?: boolean }; system: Sys }
export type FeedKind = keyof Data
const LOAD: { [K in FeedKind]: (p: any) => Promise<Page<Data[K]>> } = { reply: (p) => loadNotices('reply', p), at: (p) => loadNotices('at', p), like: loadLikes, system: loadSys }
export const feedKey = (k: FeedKind) => ['messages', 'feed', k]

export function useFeed<K extends FeedKind>(kind: K) {
  const q = useInfiniteQuery({ queryKey: feedKey(kind), queryFn: ({ pageParam }) => (LOAD[kind] as (p: any) => Promise<Page<Data[K]>>)(pageParam), initialPageParam: null as unknown, getNextPageParam: (l) => l.next })
  const unread = useUnread((x) => x[kind])
  // 打开着且窗口在前台：有新的就刷新列表，并清掉红点（服务器在读取列表时清零，系统通知要单独上报）
  useEffect(() => {
    const f = () => {
      if (!useUnread.getState()[kind] || !document.hasFocus() || !q.data) return
      setUnread({ [kind]: 0 })
      const fresh = Date.now() - q.dataUpdatedAt < 5000
      if (!fresh) void q.refetch()
      const top = (q.data.pages[0]?.items[0] as Sys | undefined)?.cursor_str
      // 这个上报是 GET，只读模式拦不住，所以自己挡
      if (kind === 'system' && top && !window.bili.env.readonly) void api.get(S + 'update_cursor', { cursor: top, has_up: 0, ...sysBase }, REF).catch(() => {})
    }
    f(); addEventListener('focus', f)
    return () => removeEventListener('focus', f)
  }, [kind, unread, !!q.data])
  const seen = new Set<string>()
  const items = (q.data?.pages.flatMap((p) => p.items) ?? []).filter((x) => { const k = keyOfItem(kind, x); return !seen.has(k) && !!seen.add(k) })
  return { ...q, items, seen: q.data?.pages[0]?.seen ?? 0 }
}
export const keyOfItem = (kind: FeedKind, x: Data[FeedKind]) => (kind === 'system' ? (x as Sys).cursor_str : kind === 'like' ? String((x as LikeItem).id) : (x as Row).key)

// ---------- 操作 ----------
/** 对评论点过的赞、发过的回复，跨列表共用 */
export const useDone = create<{ like: Record<number, boolean>; reply: Record<number, string[]> }>(() => ({ like: {}, reply: {} }))
export async function likeComment(i: NoticeItem, on: boolean) {
  const put = (v: boolean) => useDone.setState((s) => ({ like: { ...s.like, [i.source_id]: v } }))
  put(on)
  try { await api.post(A + '/x/v2/reply/action', { oid: i.subject_id, type: i.business_id, rpid: i.source_id, action: on ? 1 : 0 }) } catch (e) { put(!on); toastError(e) }
}
export async function replyComment(r: Row, d: { text: string; pictures: unknown[]; atMap: Record<string, number> }) {
  const i = r.item, root = commentRef(i)?.root ?? i.source_id, child = root !== i.source_id
  await api.post(A + '/x/v2/reply/add', {
    oid: i.subject_id, type: i.business_id, root, parent: i.source_id, message: (child ? `回复 @${r.user.nickname} :` : '') + d.text, plat: 1, gaia_source: 'main_web',
    at_name_to_mid: Object.keys(d.atMap).length || child ? JSON.stringify({ ...(child ? { [r.user.nickname]: r.user.mid } : {}), ...d.atMap }) : undefined,
    pictures: d.pictures.length ? JSON.stringify(d.pictures) : undefined,
  }, { wbi: true })
  useDone.setState((s) => ({ reply: { ...s.reply, [i.source_id]: [...(s.reply[i.source_id] ?? []), d.text || '[图片]'] } }))
}
const TP = { like: 0, reply: 1, at: 2 }
export async function removeNotice(kind: 'like' | 'reply' | 'at', id: number) {
  const key = feedKey(kind), old = queryClient.getQueryData<InfiniteData<Page<any>>>(key)
  queryClient.setQueryData<InfiniteData<Page<any>>>(key, (d) => d && { ...d, pages: d.pages.map((p) => ({ ...p, items: p.items.filter((x) => x.id !== id) })) })
  try { await api.post(A + '/x/msgfeed/del', { tp: TP[kind], id, build: 0, mobi_app: 'web' }) } catch (e) { queryClient.setQueryData(key, old); toastError(e) }
}
export async function muteLike(x: LikeItem, off: boolean) {
  const put = (v: 0 | 1) => queryClient.setQueryData<InfiniteData<Page<LikeItem>>>(feedKey('like'), (d) => d && { ...d, pages: d.pages.map((p) => ({ ...p, items: p.items.map((i) => (i.id === x.id ? { ...i, notice_state: v } : i)) })) })
  put(off ? 1 : 0)
  try { await api.post(A + '/x/msgfeed/notice', { tp: 0, id: x.id, notice_state: off ? 1 : 0, platform: 'web', build: 0, mobi_app: 'web' }) } catch (e) { put(off ? 0 : 1); toastError(e) }
}
