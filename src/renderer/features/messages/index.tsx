import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { EllipsisVertical, Search } from 'lucide-react'
import { useMe } from '@/lib/me'
import { nav, usePanel } from '@/lib/nav'
import { slide } from '@/lib/slide'
import type { MessageTab, Routes } from '@/lib/types'
import { useUnread } from '@/lib/unread'
import { Button, Empty, ErrorState, Grow, IconButton, Page, SearchInput, Tabs, openMenu, type MenuItem } from '@/ui'
import { ensureSession, loadSessions, useChat } from './chat'
import { resume } from './global'
import { FeedRow, GROUP, GROUPS, Sessions, useFold, type Group } from './Sessions'
import { Head, Loading, Thread } from './Thread'
import { Likes, Notices, System } from './Notices'
import s from './messages.module.css'

const TABS: [MessageTab, string][] = [['chat', '私信'], ['reply', '回复我的'], ['at', '@我的'], ['like', '收到的赞'], ['system', '系统通知']]
/** 从“推送和通知”点进来的聊天，退回去还在系统通知 */
const back = () => nav.replace('messages', { tab: usePanel.getState().messages?.tab === 'system' ? 'system' : 'chat' })

/** 一层页面。at：0 在眼前，1 在右边外面，-1 被盖住（往左退三分之一）。
 *  外框负责裁切、内层反向补偿，三个位移走同一条弹簧：两层始终首尾相接，玻璃不用垫实底，中途反向也对得上 */
function Layer({ at, onGone, children }: { at: -1 | 0 | 1; /** 完全移出右边之后 */ onGone?(): void; children?: ReactNode }) {
  const out = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), first = useRef(true), focus = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const o = out.current!, w = o.offsetWidth, to = at * w, fix = at < 0 ? (w * 2) / 3 : 0, snap = first.current
    first.current = false
    o.style.visibility = 'visible'
    slide(inner.current!, fix, { from: snap ? fix : undefined })
    slide(o, to, { from: snap ? to : undefined, onRest: () => { if (at) o.style.visibility = 'hidden'; if (at > 0) onGone?.() } })
    if (!at && !snap) focus.current?.focus({ preventScroll: true })
  }, [at])
  useLayoutEffect(() => () => { first.current = true }, []) // 面板重新打开时直接就位，不补动画
  return <div ref={out} className={s.layer} data-under={at < 0 || undefined} inert={at !== 0} onFocus={(e) => { focus.current = e.target }}><div ref={inner} className={s.page}>{children}</div></div>
}
/** 留住最后一个值，等这一层滑出去再放掉 */
function useLinger<T>(v: T | undefined) {
  const [keep, set] = useState(v)
  if (v !== undefined && v !== keep) set(v)
  return [v ?? keep, () => set(undefined)] as const
}

function Chat({ talker, active }: { talker: number; active: boolean }) {
  // 群和人的 id 可能相同，优先当成人
  const group = useChat((x) => !x.sessions['1:' + talker] && !!x.sessions['2:' + talker])
  const ready = useChat((x) => x.ready), error = useChat((x) => x.error)
  useEffect(() => { if (ready) void ensureSession(talker) }, [talker, ready])
  const k = `${group ? 2 : 1}:${talker}`
  if (ready) return <Thread key={k} k={k} active={active} onBack={back} />
  return <><Head onBack={back} />{error ? <div className={s.mid}><ErrorState small error={error} onRetry={() => void loadSessions(true)} /></div> : <div className={s.wait}><Loading /></div>}</>
}
/** 每个通知标签各自记住看到哪了 */
const tops: Partial<Record<MessageTab, number>> = {}
function Feed({ tab, station, onPush }: { onPush(): void; tab: Exclude<MessageTab, 'chat'>; station: boolean }) {
  const page = useRef<HTMLDivElement>(null)
  // 数据有缓存，回来时高度够，直接滚到原处
  useLayoutEffect(() => {
    const e = page.current!, f = () => { tops[tab] = e.scrollTop }
    e.scrollTop = tops[tab] ?? 0
    e.addEventListener('scroll', f, { passive: true })
    return () => e.removeEventListener('scroll', f)
  }, [])
  return <Page ref={page} pad={false}>{tab === 'like' ? <Likes /> : tab === 'system' ? <><div className={s.push}><FeedRow onOpen={onPush} /></div><System station={station} /></> : <Notices kind={tab} />}</Page>
}

export default function Messages(p: Routes['messages']) {
  const tab = p.tab ?? 'chat', talker = p.talker, me = useMe(), unread = useUnread()
  const [fold, flip] = useFold(), [inside, setInside] = useState<Group>(), [station, setStation] = useState(false)
  const [q, setQ] = useState(''), [finding, setFinding] = useState(false)
  const group = inside === (tab === 'system' ? 'feed' : tab === 'chat' ? 'stranger' : null) ? inside : undefined
  const [chat, dropChat] = useLinger(talker), [list, dropList] = useLinger(group)
  const unfind = () => { setFinding(false); setQ('') }
  // 从通知点去别的页面、再打开面板时，回到刚才那个标签接着看
  useLayoutEffect(() => { if (!p.tab && !talker && resume.tab) nav.replace('messages', { tab: resume.tab }); resume.tab = undefined }, [p])
  // 关上面板就回到第一层，下次打开总在列表
  useEffect(() => () => { setInside(undefined); unfind() }, [])

  // Esc、鼠标侧键：只退一层
  const step = useRef<() => boolean>(() => false)
  step.current = () => { if (talker) back(); else if (group) setInside(undefined); else if (finding) unfind(); else return false; return true }
  useEffect(() => {
    // 菜单、弹窗、看图自己关，这里只标记“处理过了”；外壳的“关面板”挂在 window 上，比这里晚，看到标记就不动
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented && (document.querySelector('[role=dialog],[role=alertdialog],[role=menu]') || step.current())) e.preventDefault() }
    const side = (e: Event) => { e.preventDefault(); if (!step.current()) usePanel.setState({ messages: null }) }
    document.addEventListener('keydown', key); addEventListener('nav:back', side)
    return () => { document.removeEventListener('keydown', key); removeEventListener('nav:back', side) }
  }, [])

  if (me && !me.isLogin) return <div className={s.root}><div className={s.mid}><Empty small title="登录后才能看消息"><Button kind="primary" onClick={() => dispatchEvent(new Event('app:login'))}>扫码登录</Button></Empty></div></div>
  const more: MenuItem[] = tab === 'chat' ? GROUPS.map((g) => ({ label: `合并${GROUP[g]}`, on: fold[g], onClick: () => flip(g) })) : tab === 'system' ? [{ label: '显示全站公告', on: station, onClick: () => setStation(!station) }] : []
  return <div className={s.root}>
    <Layer at={talker || group ? -1 : 0}>
      <header className={s.head}>{finding && tab === 'chat'
        ? <><SearchInput autoFocus live placeholder="搜索会话或联系人" onSearch={setQ} /><Button className={s.cancel} onClick={unfind}>取消</Button></>
        : <><h1>消息</h1><Grow />{tab === 'chat' && <IconButton label="搜索" onClick={() => setFinding(true)}><Search size={20} /></IconButton>}{more.length > 0 && <IconButton label="更多" onClick={(e) => openMenu(e.currentTarget, more)}><EllipsisVertical size={20} /></IconButton>}</>}</header>
      <Tabs className={s.tabs} value={tab} onChange={(t) => { unfind(); setInside(undefined); nav.replace('messages', { tab: t }) }} options={TABS.map(([value, label]) => ({ value, label: <span className={s.tab} title={unread[value] ? `${unread[value]} 条未读` : undefined}>{label}{unread[value] > 0 && <i aria-label={`${unread[value]} 条未读`} />}</span> }))} />
      <div className={s.body}>{tab === 'chat' ? <Sessions q={q} fold={fold} onGroup={setInside} /> : <Feed key={tab} tab={tab} station={station} onPush={() => setInside('feed')} />}</div>
    </Layer>
    <Layer at={talker ? (group ? -1 : 1) : group ? 0 : 1} onGone={talker ? undefined : dropList}>{list && <><Head title={GROUP[list]} onBack={() => setInside(undefined)} /><div className={s.body}><Sessions group={list} fold={fold} /></div></>}</Layer>
    <Layer at={talker ? 0 : 1} onGone={dropChat}>{chat !== undefined && <Chat talker={chat} active={!!talker} />}</Layer>
  </div>
}
