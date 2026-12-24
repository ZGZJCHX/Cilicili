import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ChevronLeft, EllipsisVertical } from 'lucide-react'
import { dateTime } from '@/lib/format'
import { nav } from '@/lib/nav'
import { useMe } from '@/lib/me'
import { Avatar, Button, ErrorState, Grow, IconButton, Skeleton, Spinner, openMenu } from '@/ui'
import { body, hidden, hintText, isHint } from './content'
import { faceOf, idOf, isFeed, loadNewer, loadOlder, loadUsers, markRead, titleOf, useChat, type Session } from './chat'
import { sessionMenu } from './Sessions'
import { Bubble } from './Bubble'
import { Composer } from './Composer'
import s from './messages.module.css'

/** 聊天里的时间：今天 18:05 / 昨天 18:05 / 12-20 18:05 */
function clock(sec: number) {
  const full = dateTime(sec), day = (d: number) => dateTime(Date.now() / 1000 - d * 86400).slice(0, 10), d = full.slice(0, 10), t = full.slice(11)
  return d === day(0) ? t : d === day(1) ? '昨天 ' + t : d.slice(0, 4) === day(0).slice(0, 4) ? full.slice(5) : full
}
export const Loading = () => <div className={s.sk}>{[200, 260, 160, 240, 120, 220].map((w, i) => <div key={i} data-mine={i % 3 === 2 || undefined}>{i % 3 !== 2 && <Skeleton w={32} h={32} style={{ flex: 'none', borderRadius: '50%' }} />}<Skeleton w={w} h={i % 2 ? 60 : 38} style={{ borderRadius: 'var(--r-in)' }} /></div>)}</div>

/** 第二层的标题行：返回、名字、右边的操作 */
export const Head = ({ title, onBack, children }: { title?: ReactNode; onBack(): void; children?: ReactNode }) =>
  <header className={s.thead}><IconButton label="返回" onClick={onBack}><ChevronLeft size={20} /></IconButton>{typeof title === 'string' ? <b className="clamp1">{title}</b> : title}<Grow />{children}</header>

export function Thread({ k, active, onBack }: { k: string; /** 正在往回退时为假：不再算打开着 */ active: boolean; onBack(): void }) {
  const t = useChat((x) => x.threads[k]), users = useChat((x) => x.users), known = useChat((x) => x.sessions[k]), meId = useChat((x) => x.me), me = useMe()
  const ses = known ?? ({ ...idOf(k), top_ts: 0, is_dnd: 0 } as Session)
  const scroller = useRef<HTMLDivElement>(null), at = useRef(0)
  const [away, setAway] = useState(false), [fresh, setFresh] = useState(0)
  const name = titleOf(ses, users), feed = known ? known.system_msg_type > 0 || (isFeed(known) && known.session_type === 1 && !!known.account_info?.name) : false

  useEffect(() => {
    if (!active) return
    useChat.setState({ open: k })
    if (ses.session_type === 1) void loadUsers([ses.talker_id])
    if (useChat.getState().threads[k]?.ready) void loadNewer(k); else void loadOlder(k)
    return () => { if (useChat.getState().open === k) useChat.setState({ open: null }) }
  }, [k, active])
  // 真正看得见时才算已读
  useEffect(() => {
    const f = () => { if (active && document.hasFocus() && useChat.getState().threads[k]?.ready) markRead(k) }
    f(); addEventListener('focus', f)
    return () => removeEventListener('focus', f)
  }, [k, known, t?.ready, active])

  // 列表倒着排（column-reverse）：scrollTop 0 就是最底，往上加载旧消息时位置天然不动
  const bottom = () => { scroller.current?.scrollTo({ top: 0 }); setFresh(0) }
  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollTop = at.current; const f = () => { at.current = 0; requestAnimationFrame(bottom) }; addEventListener('messages:sent', f); return () => removeEventListener('messages:sent', f) }, [])
  const more = () => { const e = scroller.current, x = useChat.getState().threads[k]; if (e && x?.ready && x.more && !x.busy && !x.error && e.scrollHeight - e.clientHeight + e.scrollTop < 900) void loadOlder(k) }
  useEffect(more, [t])
  const list = useMemo(() => (t?.msgs ?? []).filter((m) => !hidden(m)), [t?.msgs])
  const images = useMemo(() => list.filter((m) => (m.msg_type === 2 || m.msg_type === 6) && m.msg_status !== 1).map((m) => body(m).url as string), [list])
  const tail = list.at(-1), prev = useRef(tail?.msg_key)
  useEffect(() => { if (prev.current !== undefined && tail && tail.msg_key !== prev.current && tail.sender_uid !== meId && at.current < -120) setFresh((n) => n + 1); prev.current = tail?.msg_key }, [tail?.msg_key])

  const mid = ses.session_type === 1 && !ses.system_msg_type ? ses.talker_id : undefined, face = <Avatar src={faceOf(ses, users)} size={32} name={name} />
  return <section className={s.thread}>
    <Head onBack={onBack} title={mid ? <button type="button" className={s.peer} aria-label={`${name}的空间`} onClick={() => nav.go('space', { mid })}>{face}<b className="clamp1">{name}</b></button> : <span className={s.peer}>{face}<b className="clamp1">{name}</b></span>}>
      {known && <IconButton label="更多" onClick={(e) => openMenu(e.currentTarget, sessionMenu(known))}><EllipsisVertical size={20} /></IconButton>}
    </Head>
    <div className={s.view}><div className={s.scroll} ref={scroller} tabIndex={-1} onScroll={(e) => { at.current = e.currentTarget.scrollTop; const a = at.current < -400; if (a !== away) setAway(a); if (at.current > -40 && fresh) setFresh(0); more() }}>
      <div className={s.flow}>
        {t?.ready && <div className={s.top}>{t.error ? <Button small onClick={() => void loadOlder(k)}>没能加载更早的消息，重试</Button> : t.busy ? <Spinner size={18} /> : t.more ? null : list.length ? '没有更早的消息' : '还没有聊过'}</div>}
        {!t?.ready && (t?.error ? <div className={s.mid}><ErrorState small error={t.error} onRetry={() => void loadOlder(k)} /></div> : <Loading />)}
        {list.map((m, i) => {
          const p = list[i - 1], gap = !p || m.timestamp - p.timestamp > 300, mine = m.sender_uid === meId, hint = isHint(m)
          const u = users[m.sender_uid], who = mine ? me?.uname ?? '' : u?.name ?? (ses.session_type === 1 ? name : '')
          return <div key={m.msg_key}>
            {gap && <time className={s.time}>{clock(m.timestamp)}</time>}
            {hint ? <p className={s.hint}>{m.msg_status === 1 ? `${mine ? '你' : ses.session_type === 2 ? who || '对方' : '对方'}撤回了一条消息` : hintText(m)}</p>
              : <Bubble m={m} k={k} mine={mine} face={mine ? me?.face : u?.face ?? (ses.session_type === 1 ? faceOf(ses, users) : undefined)} name={who} showName={ses.session_type === 2} head={gap || isHint(p) || p.sender_uid !== m.sender_uid} images={images} />}
          </div>
        })}
      </div>
    </div>
    {(away || fresh > 0) && <Button small className={s.down} icon={<ArrowDown size={14} />} onClick={bottom}>{fresh ? `${fresh} 条新消息` : '回到最新'}</Button>}</div>
    {!feed && <Composer k={k} name={name || '对方'} autoFocus />}
  </section>
}
