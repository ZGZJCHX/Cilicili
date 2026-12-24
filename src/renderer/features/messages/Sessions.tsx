import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bell, BellOff, ChevronRight, EllipsisVertical, Pin, PinOff, Rss, Trash2, User, UserRound } from 'lucide-react'
import { A, api } from '@/lib/api'
import { ago } from '@/lib/format'
import { nav, usePanel } from '@/lib/nav'
import { Avatar, Button, Dot, Empty, ErrorState, Skeleton, Spinner, confirm, openMenu, type MenuItem } from '@/ui'
import { summary } from './content'
import { addUser, faceOf, isFeed, keyOf, loadSessions, removeSession, setDnd, setTop, sorted, titleOf, useChat, type Session } from './chat'
import s from './messages.module.css'

const show = (talker?: number, tab: 'chat' | 'system' = 'chat') => nav.replace('messages', { tab, talker })
export function sessionMenu(x: Session): MenuItem[] {
  return [
    { label: x.top_ts ? '取消置顶' : '置顶', icon: x.top_ts ? <PinOff size={16} /> : <Pin size={16} />, onClick: () => void setTop(x, !x.top_ts) },
    { label: x.is_dnd ? '恢复提醒' : '免打扰', icon: x.is_dnd ? <Bell size={16} /> : <BellOff size={16} />, onClick: () => void setDnd(x, !x.is_dnd) },
    ...(x.session_type === 1 && !x.system_msg_type ? [{ label: '查看空间', icon: <User size={16} />, onClick: () => nav.go('space', { mid: x.talker_id }) }] : []),
    { sep: true, label: '' },
    { label: '删除会话', icon: <Trash2 size={16} />, danger: true, onClick: async () => {
      if (!(await confirm({ title: '删除这个会话？', body: '聊天记录会从列表里移除，对方那边不受影响。', ok: '删除', danger: true }))) return
      if ((await removeSession(x)) && usePanel.getState().messages?.talker === x.talker_id) show(undefined, usePanel.getState().messages?.tab === 'system' ? 'system' : 'chat')
    } },
  ]
}
/** 合并开关记在本机。推送和通知不在私信里，固定从“系统通知”进 */
export interface Fold { stranger: boolean }
const FOLD = 'messages.fold'

export type Group = 'stranger' | 'feed'
export const GROUPS = ['stranger'] as const
export const GROUP: Record<Group, string> = { stranger: '未关注的人', feed: '推送和通知' }
/** 自己置顶的 UP 只是最近一条碰巧是投稿推送，仍留在私信里 */
const groupOf = (x: Session): Group | null => (isFeed(x) && !(x.top_ts > 0 && !x.system_msg_type) ? 'feed' : x.session_type === 1 && !x.is_follow ? 'stranger' : null)

export function useFold() {
  const [fold, set] = useState<Fold>({ stranger: false })
  useEffect(() => { void window.bili.store.get<Fold>(FOLD).then((f) => f && set(f)) }, [])
  return [fold, (g: keyof Fold) => { const f = { ...fold, [g]: !fold[g] }; set(f); void window.bili.store.set(FOLD, f) }] as const
}
/** 各个列表滚到哪了：切标签、关面板再回来还在原处 */
const tops: Record<string, number> = {}

export function Sessions({ q = '', group: inside, fold, onGroup }: { q?: string; group?: Group; fold: Fold; onGroup?(g: Group): void }) {
  const st = useChat(), { users } = st
  const box = useRef<HTMLDivElement>(null), at = q ? 'q' : inside ?? 'main'
  useEffect(() => { if (!useChat.getState().ready) void loadSessions(true) }, [st.ready])

  const all = useMemo(() => sorted(st.sessions), [st.sessions])
  const rows = useMemo(() => {
    if (q) { const w = q.toLowerCase(); return all.filter((x) => titleOf(x, users).toLowerCase().includes(w) || summary(x.last_msg, st.me).toLowerCase().includes(w)) }
    if (inside) return all.filter((x) => groupOf(x) === inside)
    return all.filter((x) => { const g = groupOf(x); return g !== 'feed' && (!g || !fold[g] || x.top_ts > 0) })
  }, [all, users, q, inside, fold, st.me])
  const folded = GROUPS.filter((g) => fold[g] && !q && !inside).map((g) => ({ g, list: all.filter((x) => groupOf(x) === g && !x.top_ts) })).filter((x) => x.list.length)
  const people = useQuery({ queryKey: ['messages', 'people', q], enabled: !!q, queryFn: async () => ((await api.get(A + '/x/v2/reply/at', { keyword: q }))?.groups ?? []).flatMap((g: any) => g.items ?? []) as { mid: number; name: string; face: string }[] })
  const others = (people.data ?? []).filter((p, i, a) => !rows.some((r) => r.talker_id === p.mid) && a.findIndex((x) => x.mid === p.mid) === i).slice(0, 12)

  // 快到底时接着加载；一屏没填满也会继续
  const more = () => { const e = box.current, x = useChat.getState(); if (e && x.ready && x.more && !x.busy && !x.error && e.scrollHeight - e.scrollTop - e.clientHeight < 700) void loadSessions() }
  useEffect(more, [st.busy, rows.length, at])
  useLayoutEffect(() => { if (box.current) box.current.scrollTop = at === 'q' ? 0 : tops[at] ?? 0 }, [at])

  const open = (x: Session) => show(x.talker_id, inside === 'feed' ? 'system' : 'chat')
  const Row = (x: Session) => {
    const name = titleOf(x, users), draft = st.drafts[keyOf(x)], failed = st.threads[keyOf(x)]?.msgs.some((m) => m.state === 'failed')
    return <div key={keyOf(x)} role="button" tabIndex={0} className={s.ses}
      onClick={() => open(x)} onKeyDown={(e) => { if (e.key === 'Enter') open(x) }} onContextMenu={(e) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, sessionMenu(x)) }}>
      <Avatar src={faceOf(x, users)} size={44} name={name} />
      <div><span><b className="clamp1">{name || <Skeleton w={96} />}</b>{x.top_ts > 0 && <Pin size={14} aria-label="已置顶" />}<time className="num">{ago(x.session_ts / 1e6)}</time></span>
        <span><small className="clamp1">{draft ? <><i>草稿</i> {draft}</> : <>{failed && <i>没发出去 </i>}{summary(x.last_msg, st.me)}</>}</small>{!!x.is_dnd && <BellOff size={14} />}{isFeed(x) ? null : x.unread_count > 0 ? (x.is_dnd ? <em className={s.mute} /> : <Dot n={x.unread_count} />) : x.biz_msg_unread_count > 0 && <em className={s.mute} />}</span></div>
    </div>
  }
  // 合并组和普通会话一起按时间排，不常年占着第一行
  const FoldRow = (g: Group, list: Session[]) => {
    const n = list.reduce((a, x) => a + (x.is_dnd ? 0 : x.unread_count), 0), l = list[0]
    return <div key={g} role="button" tabIndex={0} className={s.ses} onClick={() => onGroup?.(g)} onKeyDown={(e) => { if (e.key === 'Enter') onGroup?.(g) }}><span className={s.gicon}><UserRound size={20} /></span><div><span><b>{GROUP[g]}</b><time className="num">{ago(l.session_ts / 1e6)}</time></span><span><small className="clamp1">{[titleOf(l, users), summary(l.last_msg, st.me)].filter(Boolean).join('：')}</small>{n > 0 ? <Dot n={n} /> : list.some((x) => x.biz_msg_unread_count > 0) ? <em className={s.mute} /> : <ChevronRight size={16} />}</span></div></div>
  }
  return <div className={s.list} ref={box} onScroll={(e) => { tops[at] = e.currentTarget.scrollTop; more() }}>
      {!st.ready ? (st.error ? <div className={s.mid}><ErrorState small error={st.error} onRetry={() => void loadSessions(true)} /></div> : Array.from({ length: 12 }, (_, i) => <div key={i} className={s.ses}><Skeleton w={44} h={44} style={{ flex: 'none', borderRadius: '50%' }} /><div><Skeleton w="45%" /><Skeleton w="80%" h={12} style={{ marginTop: 8 }} /></div></div>)) : <>
        {rows.filter((x) => x.top_ts > 0).map(Row)}
        {[...rows.filter((x) => !x.top_ts).map((x) => ({ ts: x.session_ts, el: Row(x) })), ...folded.map(({ g, list }) => ({ ts: list[0].session_ts, el: FoldRow(g, list) }))].sort((a, b) => b.ts - a.ts).map((x) => x.el)}
        {others.length > 0 && <><h4>联系人</h4>{others.map((p) => <div key={p.mid} role="button" tabIndex={0} className={s.ses} onClick={() => { addUser(p.mid, p); show(p.mid) }} onKeyDown={(e) => { if (e.key === 'Enter') { addUser(p.mid, p); show(p.mid) } }}><Avatar src={p.face} size={44} name={p.name} /><b className="clamp1">{p.name}</b></div>)}</>}
        {st.busy ? <div className={s.end}><Spinner size={18} /></div> : st.error ? <div className={s.end}><Button small onClick={() => void loadSessions()}>加载失败，重试</Button></div> : !rows.length && !folded.length && !others.length && !st.more && !people.isFetching && <div className={s.mid}>{q ? <Empty small title="没有找到"><p>换个名字试试。</p></Empty> : inside === 'feed' ? <Empty small title="还没有推送和通知" /> : <Empty small title="还没有私信"><p>在 UP 主的空间里可以给他发私信。</p></Empty>}</div>}
      </>}
  </div>
}
/** “系统通知”顶上的入口：UP 主的投稿推送和官方号。只是放在这里备查，不提示未读 */
export function FeedRow({ onOpen }: { onOpen(): void }) {
  const { ready, sessions, users, me } = useChat()
  useEffect(() => { if (!ready) void loadSessions(true) }, [ready])
  const l = useMemo(() => sorted(sessions).find((x) => groupOf(x) === 'feed'), [sessions])
  return <div role="button" tabIndex={0} className={s.ses} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen() }}><span className={s.gicon}><Rss size={20} /></span><div><span><b>{GROUP.feed}</b>{l && <time className="num">{ago(l.session_ts / 1e6)}</time>}</span><span><small className="clamp1">{(l && [titleOf(l, users), summary(l.last_msg, me)].filter(Boolean).join('：')) || 'UP 主的投稿推送和官方账号'}</small><ChevronRight size={16} /></span></div></div>
}
