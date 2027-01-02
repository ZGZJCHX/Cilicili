import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowDown, Smile } from 'lucide-react'
import { Button, Fold, IconButton, POPUP_OUT, Spinner, Tabs, cx, openMenu, popup, toast, toastError, usePresence } from '@/ui'
import { nav } from '@/lib/nav'
import { img } from '@/lib/format'
import { every } from '@/lib/idle'
import { loadEmotes, sendDanmu, type EmotePack, type Emoticon } from './data'
import type { LiveEvent, ScEvent } from './protocol'
import s from './room.module.css'

export type ChatItem = Extract<LiveEvent, { type: 'dm' | 'sc' | 'notice' }>
/** 礼物、上舰、进场：聊天底下只占一行 */
export type Ticker = Extract<LiveEvent, { type: 'gift' | 'guard' | 'enter' }> & { at?: number }
const GUARD = ['', '总督', '提督', '舰长']
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0')

function rich(text: string, emots?: Record<string, string>): ReactNode {
  if (!emots) return text
  return text.split(/(\[[^\[\]]+\])/).map((p, i) => (emots[p] ? <img key={i} className={s.emot} src={img(emots[p])} alt={p} /> : p))
}

const Row = memo(function Row({ m, me }: { m: ChatItem; me: number }) {
  if (m.type === 'notice') return <li className={s.notice}>{m.text}</li>
  if (m.type === 'sc') return <li className={s.sc}><ScCard sc={m} /></li>
  const menu = (e: React.MouseEvent) => {
    e.preventDefault()
    openMenu({ x: e.clientX, y: e.clientY }, [
      { label: '复制弹幕', onClick: () => window.bili.clipboard.writeText(m.text).then(() => toast('已复制')) },
      ...(m.uid ? [{ label: `查看 ${m.name}`, onClick: () => nav.go('space', { mid: m.uid }) }] : []),
    ])
  }
  return <li className={cx(s.dm, m.uid === me && me > 0 && s.mine)} onContextMenu={menu}>
    {m.medal && <span className={s.medal} style={{ '--c': hex(m.medal.color || 0x5896de) } as CSSProperties}>{m.medal.name}<i className="num">{m.medal.level}</i></span>}
    {m.guard > 0 && <span className={s.tag}>{GUARD[m.guard]}</span>}
    {m.admin && <span className={s.tag}>房管</span>}
    <button type="button" className={cx(s.name, m.guard > 0 && s.vip)} onClick={() => m.uid && nav.go('space', { mid: m.uid })}>{m.name}</button>
    {m.image ? <img className={s.sticker} src={img(m.image.url)} alt={m.text} /> : <span className={s.text}>{rich(m.text, m.emots)}</span>}
  </li>
})

function ScCard({ sc }: { sc: ScEvent }) {
  return <div className={s.scCard} style={{ '--c': sc.color, '--bg': sc.bottom } as CSSProperties}>
    <header><img src={img(sc.face, 24, 24)} alt="" /><b className="clamp1">{sc.name}</b><span className="num">¥{sc.price}</span></header>
    <p>{sc.message}</p>
  </div>
}

/** 还在有效期内的醒目留言，挂在聊天顶部 */
function Pinned({ list }: { list: ScEvent[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now() / 1000)
  useEffect(() => { setNow(Date.now() / 1000); return every(5000, () => setNow(Date.now() / 1000)) }, [list])
  const live = list.filter((x) => x.end > now).reverse()
  if (!live.length) return null
  const shown = live.find((x) => x.id === open)
  return <div className={s.pinned}>
    <div className={s.chips}>{live.map((x) => <button key={x.id} type="button" style={{ '--c': x.color } as CSSProperties} aria-expanded={open === x.id} onClick={() => setOpen(open === x.id ? null : x.id)}><img src={img(x.face, 20, 20)} alt="" /><span className="num">¥{x.price}</span></button>)}</div>
    <Fold open={!!shown}>{shown && <div className={s.pin}><ScCard sc={shown} /></div>}</Fold>
  </div>
}

export function Chat({ roomId, me, items, scs, state, placeholder, ticker, showTicker, onToggleTicker, enteredAt, header, about, hidden }: {
  /** 主播信息，放在标签上面 */ header: ReactNode; about: ReactNode; hidden: boolean
  roomId: number; me: number; items: ChatItem[]; scs: ScEvent[]; state: 'connecting' | 'open' | 'closed'; placeholder: string
  ticker: Ticker | null; showTicker: boolean; onToggleTicker(): void; /** 进房秒数，发弹幕要带 */ enteredAt: number
}) {
  const list = useRef<HTMLUListElement>(null)
  const stick = useRef(true)
  const [tab, setTab] = useState<'chat' | 'about'>('chat')
  const [unread, setUnread] = useState(0)
  const [paused, setPaused] = useState(false)
  const seen = useRef<string>('')
  const lastTop = useRef(0)

  const toEnd = () => { const el = list.current!; el.scrollTop = el.scrollHeight; lastTop.current = el.scrollTop }
  const hold = () => { stick.current = false; setPaused(true) }
  useLayoutEffect(() => {
    const lastId = items[items.length - 1]?.id ?? ''
    if (stick.current) { toEnd(); setUnread(0) }
    else if (lastId !== seen.current) {
      let i = items.length - 1, n = 0
      while (i >= 0 && items[i].id !== seen.current) { n++; i-- }
      setUnread((x) => x + n)
    }
    seen.current = lastId
  }, [items])
  // 页面从后台回来或尺寸变化时，保持贴底
  useEffect(() => {
    const el = list.current!
    const ro = new ResizeObserver(() => { if (stick.current) toEnd() })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // 往上翻就停（哪怕只翻了一点，否则下一批弹幕会把人拽回去）；回到最底下才恢复
  const onScroll = () => {
    const el = list.current!
    if (!el.clientHeight) return
    const up = el.scrollTop < lastTop.current - 1
    lastTop.current = el.scrollTop
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 8) { stick.current = true; setPaused(false); setUnread(0) }
    else if (up) hold()
  }
  const resume = () => { stick.current = true; setPaused(false); setUnread(0); toEnd() }

  return <aside className={s.chat} hidden={hidden}>
    {header}
    <div className={s.chatHead}>
      <Tabs value={tab} options={[{ value: 'chat', label: '聊天' }, { value: 'about', label: '简介' }]} onChange={(v) => setTab(v as 'chat' | 'about')} />
      {state !== 'open' && <span className={s.conn}><Spinner size={12} />{state === 'closed' ? '重新连接中' : '连接中'}</span>}
      <span className={s.grow} />
      {tab === 'chat' && <Button small kind="ghost" aria-pressed={showTicker} onClick={onToggleTicker}>{showTicker ? '隐藏礼物进场' : '显示礼物进场'}</Button>}
    </div>
    {tab === 'about' && <div className={cx(s.about, 'selectable')}>{about}</div>}
    <div className={s.chatBody} hidden={tab !== 'chat'}>
      <Pinned list={scs} />
      <div className={s.listWrap}>
        <ul ref={list} className={cx(s.list, 'selectable')} onScroll={onScroll} onWheel={(e) => { if (e.deltaY < 0 && e.currentTarget.scrollHeight > e.currentTarget.clientHeight) hold() }} onLoadCapture={() => { if (stick.current) toEnd() }}>{items.map((m) => <Row key={m.id} m={m} me={me} />)}</ul>
        {!items.length && state === 'open' && <p className={s.quiet}>还没有人说话</p>}
        {paused && <button type="button" className={s.jump} onClick={resume}><ArrowDown size={14} />{unread ? `${unread} 条新消息` : '回到最新'}</button>}
      </div>
      {showTicker && <p className={s.ticker}>{ticker && <><b className="clamp1">{ticker.name}</b><span className={s.what} data-pay={ticker.type !== 'enter' || undefined}>{ticker.type === 'enter' ? '进入直播间' : ticker.type === 'gift' ? `投喂 ${ticker.gift}${ticker.num > 1 ? ` ×${ticker.num}` : ''}` : `开通了${GUARD[ticker.level]}${ticker.num > 1 ? ` ×${ticker.num}` : ''}`}</span></>}</p>}
      <Composer roomId={roomId} me={me} placeholder={placeholder} enteredAt={enteredAt} onSent={resume} />
    </div>
  </aside>
}

function Composer({ roomId, me, placeholder, enteredAt, onSent }: { roomId: number; me: number; placeholder: string; enteredAt: number; onSent(): void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [packs, setPacks] = useState<EmotePack[] | null>(null)
  const [pack, setPack] = useState(0)
  const [open, setOpen] = useState(false), [show, leave] = usePresence(open, POPUP_OUT)
  const last = useRef(0)
  const send = async (msg: string, emote = false) => {
    if (!msg.trim() || busy) return
    if (Date.now() - last.current < 1000) return toast('发得太快了，等一下再发')
    last.current = Date.now(); setBusy(true)
    try { await sendDanmu(roomId, enteredAt, msg.trim(), emote); if (!emote) setText(''); setOpen(false); onSent() }
    catch (e) { toastError(e) }
    finally { setBusy(false) }
  }
  const toggle = () => {
    setOpen(!open)
    if (!packs) loadEmotes(roomId).then((p) => setPacks(p.filter((x) => x.emoticons?.length)), (e) => { setOpen(false); toastError(e) })
  }
  if (!me) return <div className={s.composer}><Button onClick={() => window.dispatchEvent(new Event('app:login'))}>登录后发弹幕</Button></div>
  const cur = packs?.[pack]
  return <div className={s.composer} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}>
    {show && <div className={cx('float', popup, s.emotes)} data-leave={leave || undefined} inert={leave}>
      {!cur ? <Spinner /> : <>
        <div className={s.emoteGrid}>{cur.emoticons.map((x: Emoticon) => <button key={x.emoticon_unique} type="button" disabled={!x.perm || busy} title={x.perm ? x.emoji : `${x.emoji}（${x.unlock_show_text || '未解锁'}）`} onClick={() => (cur.pkg_type === 3 ? setText((t) => (t + x.emoji).slice(0, 40)) : send(x.emoticon_unique, true))}><img src={img(x.url)} alt={x.emoji} loading="lazy" /></button>)}</div>
        {packs!.length > 1 && <div className={s.packs}>{packs!.map((p, i) => <button key={p.pkg_id} type="button" aria-label={p.pkg_name} title={p.pkg_name} aria-selected={i === pack} onClick={() => setPack(i)}><img src={img(p.current_cover, 24, 24)} alt="" /></button>)}</div>}
      </>}
    </div>}
    <label className={s.field}>
      <input value={text} maxLength={40} placeholder={placeholder || '发个弹幕'} aria-label="弹幕内容" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void send(text) }} />
      <IconButton small label="表情" on={open} onClick={toggle}><Smile size={20} /></IconButton>
    </label>
    <Button busy={busy} disabled={!text.trim()} onClick={() => send(text)}>发送</Button>
  </div>
}
