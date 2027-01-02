import { CircleUserRound, Pause, Play, SquarePen } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { every } from '@/lib/idle'
import { useNow } from '@/lib/now'
import { useDrawer } from '@/lib/slide'
import { nav, usePanel, useRoute } from '@/lib/nav'
import { setSettings } from '@/lib/settings'
import { useDark } from '@/lib/theme'
import { pinsApi, usePins } from '@/lib/pins'
import { useUnread } from '@/lib/unread'
import { useMe } from '@/lib/me'
import type { RouteName } from '@/lib/types'
import { Avatar, Dot, Img, Tip, cx } from '@/ui'
import { useFly } from '@/ui/glass'
import { CoverGlow } from './Ambient'
import { BangumiIcon, CreateIcon, FanIcon, GearIcon, HomeIcon, LiveIcon, MailIcon, MineIcon, MoonIcon, SunIcon, UploadIcon } from './icons'
import s from './shell.module.css'

/** 播放窗口里正在放的视频：点封面叫出窗口，点按钮暂停或继续 */
function NowPlaying() {
  const now = useNow((x) => x.now), dark = useDark()
  if (!now) return null
  return <div className={s.now} data-playing={now.playing || undefined}>{/* 颜色按深浅色调过，等界面真的换完再重画 */}<CoverGlow key={String(dark)} cover={now.cover} part="now" />
    <Tip side="right" text={now.title}><button className={s.nowcover} aria-label={'打开播放窗口：' + now.title} onClick={() => void window.bili.invoke('window:player', null)}><Img src={now.cover} w={96} h={96} style={{ aspectRatio: 1 }} /></button></Tip>
    <button className={s.nowbtn} aria-label={now.playing ? '暂停' : '继续播放'} onClick={() => void window.bili.invoke('window:toggle')}>{now.playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}</button>
  </div>
}
export function Sidebar() {
  const route = useRoute(), me = useMe(), dark = useDark()
  const unread = useUnread((x) => x.total), panel = usePanel((x) => x.messages)
  const hasNew = usePins((x) => x.pins.some((p) => pinsApi.hasNew(x, p.mid)))
  // 用普通函数而不是组件：每次重画都保留同一个按钮，选中块才能滑过去
  const item = ({ n, label, icon, on, dot }: { n: RouteName; label: string; icon: ReactNode; on: boolean; dot?: boolean }) => <button key={n} className={s.item} aria-current={on ? 'page' : undefined} onClick={() => (nav.go as any)(n, {})}>{icon}{label}{dot && !on && <span className={s.badge} style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--accent)' }} />}</button>
  const mine = route.name === 'space' && !!me && Number(route.params.mid) === Number(me.mid)
  const foot = ({ id, label, icon, on, panel, onClick, badge = 0 }: { /** 文字会变的按钮要给，换字时才不会被重建 */ id?: string; label: string; icon: ReactNode; on?: boolean; panel?: boolean; onClick(): void; badge?: number }) => <Tip key={id ?? label} side="right" text={label}><button aria-label={label} aria-current={on ? 'page' : undefined} aria-expanded={panel} onClick={onClick}>{icon}<span className={s.badge}><Dot n={badge} /></span></button></Tip>
  const bar = useRef<HTMLElement>(null)
  useFly(bar, mine ? 'mine' : route.name)
  return <nav ref={bar} className={cx('glass', s.side)}>
    {['home', 'live', 'bangumi', 'following', 'library', 'creator', 'settings'].includes(route.name) || mine ? <i className={s.sel} data-pick="" aria-hidden /> : null}
    {item({ n: 'home', label: '首页', icon: <HomeIcon on={route.name === 'home'} />, on: route.name === 'home' })}
    {item({ n: 'following', label: '动态', icon: <FanIcon on={route.name === 'following'} />, on: route.name === 'following', dot: hasNew })}
    {item({ n: 'bangumi', label: '追番', icon: <BangumiIcon on={route.name === 'bangumi'} />, on: route.name === 'bangumi' })}
    {item({ n: 'live', label: '直播', icon: <LiveIcon on={route.name === 'live'} />, on: route.name === 'live' })}
    {item({ n: 'library', label: '我的', icon: <MineIcon on={route.name === 'library'} />, on: route.name === 'library' })}
    {item({ n: 'creator', label: '创作', icon: <CreateIcon on={route.name === 'creator'} />, on: route.name === 'creator' })}
    <NowPlaying />
    <div className={s.foot}>
      {me?.isLogin ? foot({ label: me.uname, icon: <Avatar src={me.face} size={32} />, on: mine, onClick: () => nav.go('space', { mid: me.mid }) })
        : <button className={s.login} onClick={() => window.dispatchEvent(new Event('app:login'))}><CircleUserRound size={24} strokeWidth={1.8} />登录</button>}
      {foot({ label: '投稿', icon: <UploadIcon />, onClick: () => nav.go('creator', { tab: 'upload' }) })}
      {foot({ label: '消息', icon: <MailIcon />, panel: !!panel, badge: unread, onClick: () => (panel ? usePanel.setState({ messages: null }) : nav.go('messages', {})) })}
      {foot({ id: 'theme', label: dark ? '换成浅色' : '换成深色', icon: dark ? <SunIcon /> : <MoonIcon />, onClick: () => setSettings({ theme: dark ? 'light' : 'dark' }) })}
      {foot({ label: '设置', icon: <GearIcon />, on: route.name === 'settings', onClick: () => nav.go('settings', {}) })}
    </div>
  </nav>
}
/** 动态页的 UP 列表：用户自己固定的 UP，红点 = 有没看过的新动态 */
export function UpRail() {
  const route = useRoute(), pins = usePins()
  const open = route.name === 'following', mid = route.name === 'following' ? route.params.mid : undefined, tab = route.name === 'following' ? route.params.tab : undefined
  const el = useRef<HTMLElement>(null)
  useDrawer(el, open, -300)
  useEffect(() => { void pinsApi.load(); const stop = every(5 * 60e3, () => void pinsApi.refreshDots()); const off = window.bili.on('auth:changed', () => void pinsApi.load()); return () => { stop(); off() } }, [])
  return <div className={s.railclip}><aside ref={el} className={cx('glass', s.rail)} aria-label="UP 主">
    <div className={s.ups}>
      <button className={s.up} aria-current={open && !mid ? 'page' : undefined} onClick={() => nav.go('following', { tab })}><span className={s.all}><FanIcon size={18} /></span><span>全部动态</span></button>
      {pins.pins.map((p) => <button key={p.mid} className={s.up} aria-current={mid === p.mid ? 'page' : undefined} onClick={() => { pinsApi.seen(p.mid); nav.go('following', { mid: p.mid, tab }) }}>{pinsApi.hasNew(pins, p.mid) && <i title="有新动态" />}<Avatar src={p.face} size={32} /><span className="clamp1">{p.name}</span></button>)}
      <button className={cx(s.up, s.manage)} onClick={() => window.dispatchEvent(new Event('pins:manage'))}><span className={s.all}><SquarePen size={15} /></span><span>管理侧栏 UP</span></button>
    </div>
  </aside></div>
}
