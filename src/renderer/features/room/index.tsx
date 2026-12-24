import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Button, Avatar, Empty, ErrorState, Skeleton, VideoGrid, cx, hang, toast, toastError } from '@/ui'
import { count } from '@/lib/format'
import { nav, useWindowTitle } from '@/lib/nav'
import { useMe } from '@/lib/me'
import { player } from '@/lib/player-bus'
import { every, isIdle } from '@/lib/idle'
import { queryClient } from '@/lib/query'
import { Player, type PushDanmaku } from './Player'
import { Chat, type ChatItem, type Ticker } from './Chat'
import { isFollowing, loadHistory, loadOffline, loadRoom, setFollow, type Room } from './data'
import type { LiveEvent, ScEvent } from './protocol'
import s from './room.module.css'

const MAX = 500
const TICKER_KEY = 'live.enter'
const PANEL_KEY = 'live.panel'
let tokens = Date.now()

export default function RoomPage({ id }: { id: number }) {
  const room = useQuery({ queryKey: ['live', 'room', id], queryFn: () => loadRoom(id), staleTime: 30e3 })
  // 进直播间就停掉点播
  useEffect(() => { player.pause() }, [])
  if (room.error && !room.data) return <ErrorState error={room.error} onRetry={() => room.refetch()} />
  if (!room.data) return <div className={s.room}><div className={s.stage}><Skeleton h="100%" r={0} /></div><aside className={s.chat}><div className={s.info}><div className={s.upRow}><Skeleton w={44} h={44} style={{ borderRadius: '50%' }} /><Skeleton w={140} /></div><Skeleton w="80%" h={20} style={{ marginTop: 12 }} /><Skeleton w="50%" style={{ marginTop: 8 }} /></div></aside></div>
  return <Live key={room.data.id} room={room.data} routeId={id} />
}

/** 聊天与房间事件：连主进程的弹幕通道 */
function useChat(room: Room, me: number, push: { current: PushDanmaku | null }, routeId: number) {
  const [items, setItems] = useState<ChatItem[]>([])
  const [scs, setScs] = useState<ScEvent[]>([])
  const [ticker, setTicker] = useState<Ticker | null>(null)
  const [state, setState] = useState<'connecting' | 'open' | 'closed'>('connecting')
  const [live, setLive] = useState<{ watched?: string; online?: string; fans?: number; liveNonce: number }>({ liveNonce: 0 })
  const filled = useRef(false)
  const meRef = useRef(me); meRef.current = me

  useEffect(() => {
    let dead = false
    if (!filled.current) {
      filled.current = true
      loadHistory(room.id).then((h) => {
        setItems((x) => { const have = new Set(x.map((m) => m.id)); return [...h.dms.filter((m) => !have.has(m.id)), ...x] })
        setScs((x) => [...h.scs.filter((m) => !x.some((y) => y.id === m.id)), ...x])
      })
    }
    const token = ++tokens
    const patch = (p: Partial<Room>) => queryClient.setQueryData<Room>(['live', 'room', routeId], (r) => r && { ...r, ...p })
    const apply = (batch: LiveEvent[]) => {
      const add: ChatItem[] = []
      let small: Ticker | null = null
      for (const e of batch) {
        if (e.type === 'dm') { add.push(e); push.current?.(e, e.uid === meRef.current && e.uid > 0) }
        else if (e.type === 'sc') { add.push(e); setScs((x) => [...x.filter((y) => y.id !== e.id && y.end > Date.now() / 1000), e]) }
        else if (e.type === 'notice') add.push(e)
        // 礼物、上舰、进场只占底部一行；进场不顶掉刚出现的礼物
        else if (e.type === 'guard' || e.type === 'gift' || e.type === 'enter') { if (e.type !== 'enter' || !small || small.type === 'enter') small = e }
        else if (e.type === 'scDel') setScs((x) => x.filter((y) => !e.ids.includes(y.id)))
        else if (e.type === 'watched') setLive((l) => ({ ...l, watched: e.text }))
        else if (e.type === 'online') setLive((l) => ({ ...l, online: e.text }))
        else if (e.type === 'fans') setLive((l) => ({ ...l, fans: e.fans }))
        else if (e.type === 'change') patch({ title: e.title, area: e.area, parent: e.parent })
        else if (e.type === 'preparing') { patch({ status: 0 }); setTimeout(() => setLive((l) => ({ ...l, liveNonce: l.liveNonce + 1 })), 1500) }
        // 开播消息可能连发两次，递增只在值变化时触发一次重连
        else if (e.type === 'live') { patch({ status: 1, startTime: Date.now() / 1000 }); setLive((l) => ({ ...l, liveNonce: Math.floor(Date.now() / 5000) })) }
      }
      if (small) {
        const m: Ticker = small, at = Date.now()
        setTicker((t) => (m.type === 'enter' && t && t.type !== 'enter' && at - (t.at ?? 0) < 4000 ? t : { ...m, at }))
      }
      if (add.length) setItems((x) => (x.length + add.length > MAX ? [...x, ...add].slice(-MAX) : [...x, ...add]))
    }
    // 让路时（后台且没在播）先攒着不重绘，回到前台一次补上；开播、下播照常处理
    let held: LiveEvent[] = []
    const offEvents = window.bili.on('live:events', (t: number, batch: LiveEvent[]) => {
      if (t !== token || dead) return
      if (!isIdle()) return apply(held.length ? held.splice(0).concat(batch) : batch)
      const now: LiveEvent[] = batch.filter((e) => e.type === 'live' || e.type === 'preparing')
      if (now.length) apply(now)
      held = held.concat(batch.filter((e) => !now.includes(e))).slice(-MAX)
    })
    const offFlush = every(1000, () => { if (held.length) apply(held.splice(0)) })
    const offState = window.bili.on('live:state', (t: number, v: 'connecting' | 'open' | 'closed') => { if (t === token && !dead) setState(v) })
    setState('connecting')
    window.bili.invoke('live:connect', token, room.id).catch(toastError)
    return () => { dead = true; offEvents(); offFlush(); offState(); void window.bili.invoke('live:close', token) }
  }, [room.id])
  return { items, scs, ticker, state, live }
}

function Follow({ uid }: { uid: number }) {
  const key = ['live', 'follow', uid]
  const q = useQuery({ queryKey: key, queryFn: () => isFollowing(uid) })
  const [busy, setBusy] = useState(false)
  const toggle = async () => {
    const next = !q.data
    setBusy(true); queryClient.setQueryData(key, next)
    try { await setFollow(uid, next); if (!next) toast('已取消关注', { action: { label: '撤销', onClick: () => void setFollow(uid, true).then(() => queryClient.setQueryData(key, true), toastError) } }) }
    catch (e) { queryClient.setQueryData(key, !next); toastError(e) }
    finally { setBusy(false) }
  }
  if (q.data === undefined) return null
  return <Button kind={q.data ? 'default' : 'primary'} icon={q.data ? undefined : <Plus size={16} />} disabled={busy} onClick={toggle}>{q.data ? '已关注' : '关注'}</Button>
}

function Offline({ room }: { room: Room }) {
  const q = useQuery({ queryKey: ['live', 'replays', room.id], queryFn: () => loadOffline(room.id, room.uid), staleTime: 5 * 60e3 })
  const d = q.data
  return <div className={s.off}>
    <div><h2>{room.uname || '主播'}还没开播</h2><p>留在这里，开播后画面会自动接上</p></div>
    {q.isLoading && <VideoGrid items={[]} min={232} loading={8} />}
    {d && <>
      {d.records.length > 0 && <section><h3>直播录像</h3><VideoGrid items={d.records} min={232} /></section>}
      {d.videos.length > 0 && <section><h3>TA 的视频</h3><VideoGrid items={d.videos} min={232} /></section>}
      {!d.records.length && !d.videos.length && <Empty small title="还没有录像，也没有投稿" />}
    </>}
  </div>
}

/** 接口给的是“12944.3万人看过”：数字和字分开，过亿的换成亿 */
function Fact({ text }: { text: string }) {
  const [all, n, unit] = text.match(/^([\d.]+)([万亿]?)/) ?? ['', '', '']
  return <span><b className="num">{unit === '万' && +n >= 1e4 ? (+n / 1e4).toFixed(1) + '亿' : all}</b> {text.slice(all.length)}</span>
}

function Live({ room, routeId }: { room: Room; routeId: number }) {
  const me = useMe()?.mid ?? 0
  const push = useRef<PushDanmaku | null>(null)
  const { items, scs, ticker, state, live } = useChat(room, me, push, routeId)
  const [off, setOff] = useState(room.status !== 1)
  const [panel, setPanel] = useState(() => localStorage.getItem(PANEL_KEY) !== '0')
  const togglePanel = () => { localStorage.setItem(PANEL_KEY, panel ? '0' : '1'); setPanel(!panel) }
  useEffect(() => { useWindowTitle.setState({ title: room.title, cover: room.cover || room.keyframe }) }, [room.title, room.cover, room.keyframe])
  useEffect(() => () => useWindowTitle.setState({ title: undefined, cover: undefined, playing: false, toggle: undefined }), [])
  const [showTicker, setShowTicker] = useState(() => localStorage.getItem(TICKER_KEY) !== '0')
  const enteredAt = useRef(Math.floor(Date.now() / 1000)).current
  const [, tick] = useState(0)
  useEffect(() => every(30e3, () => tick((n) => n + 1)), [])
  const mins = room.startTime > 0 ? Math.max(0, Math.floor((Date.now() / 1000 - room.startTime) / 60)) : 0

  const header = <header className={s.info}>
    <div className={s.upRow}>
      <Avatar src={room.face} size={44} mid={room.uid} name={room.uname} />
      <div className={s.who}>
        <button type="button" className={s.uname} onClick={() => nav.go('space', { mid: room.uid })}>{room.uname}</button>
        <p><b className="num">{count(live.fans ?? room.fans)}</b> 粉丝</p>
      </div>
      <Follow uid={room.uid} />
    </div>
    <h1 className={cx('clamp2 selectable', hang(room.title))} title={room.title}>{room.title}</h1>
    <div className={s.facts}>
      {room.area && <span>{room.parent} · {room.area}</span>}
      {!off && <Fact text={live.watched || room.watched || `${count(room.online)}人气`} />}
      {!off && live.online && <span><b className="num">{count(live.online)}</b> 在线</span>}
      {!off && mins > 0 && <span className="num">已播 {mins >= 2880 ? `${Math.floor(mins / 1440)}天` : `${mins >= 60 ? `${Math.floor(mins / 60)}小时` : ''}${mins % 60}分钟`}</span>}
    </div>
  </header>
  const about = room.news || room.desc ? <>
    {room.news && <section><h2>主播公告</h2><p>{room.news}</p></section>}
    {room.desc && <section><h2>直播间简介</h2><p>{room.desc}</p></section>}
  </> : <Empty title="主播没有写简介" />

  return <div className={s.room} data-wide={!panel || undefined}>
    <div className={s.stage}>
      <Player roomId={room.id} cover={room.keyframe || room.cover} liveNonce={live.liveNonce} pushRef={push} offline={<Offline room={room} />} onStatus={setOff} panel={panel} onPanel={togglePanel} />
    </div>
    <Chat header={header} about={about} hidden={!panel} roomId={room.id} me={me} items={items} scs={scs} state={state} placeholder={room.placeholder} enteredAt={enteredAt}
      ticker={ticker} showTicker={showTicker} onToggleTicker={() => { localStorage.setItem(TICKER_KEY, showTicker ? '0' : '1'); setShowTicker(!showTicker) }} />
  </div>
}
