import { Activity, Component, Suspense, lazy, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { PAGES, GLOBALS } from './registry'
import { CoverGlow } from './Ambient'
import { LOGO } from './logo'
import { Sidebar, UpRail } from './Sidebar'
import { WindowButtons } from './WindowButtons'
import { nav, ROOTS, useWindowTitle, useHeader, useNav, usePanel, useRoute, type Entry } from '@/lib/nav'
import { player, usePlayer } from '@/lib/player-bus'
import type { Route } from '@/lib/types'
import { useSettings } from '@/lib/settings'
import { openLink } from '@/lib/link'
import { ErrorState, Hosts, IconButton, SearchInput, Tabs, cx } from '@/ui'
import { slide, useDrawer } from '@/lib/slide'
import { startNow } from '@/lib/now'
import { followTheme } from '@/lib/theme'
import s from './shell.module.css'

/** 顶栏搜索框：features/search/SearchBox.tsx 存在时用它（带联想和历史） */
const box = import.meta.glob<{ default: React.ComponentType }>('../features/search/SearchBox.tsx')
const loadBox = Object.values(box)[0]
const SearchBox = loadBox ? lazy(loadBox) : () => <SearchInput placeholder="搜索视频、UP 主、番剧" onSearch={(q) => q && nav.go('search', { q })} />

class Boundary extends Component<{ children: ReactNode }, { e: unknown }> {
  state = { e: null as unknown }
  static getDerivedStateFromError(e: unknown) { return { e } }
  componentDidCatch(e: unknown) { console.error('page crashed', e) }
  render() { return this.state.e ? <div className={s.crash}><ErrorState error={this.state.e} onRetry={() => this.setState({ e: null })} /></div> : this.props.children }
}
/** 最近看过的 8 个页面保留在后台：返回时列表和滚动位置原样还在 */
function Views({ keep = 8 }: { keep?: number }) {
  const { stack, index } = useNav()
  const cur = stack[index], order = useRef<number[]>([])
  order.current = [cur.id, ...order.current.filter((i) => i !== cur.id)].slice(0, keep)
  const byId = new Map<number, Entry>()
  for (const e of stack) byId.set(e.id, e)
  byId.set(cur.id, cur)
  const alive = [...byId.values()].filter((e) => order.current.includes(e.id)).sort((a, b) => a.id - b.id)
  return <>{alive.map((e) => { const P = PAGES[e.route.name] as React.ComponentType<any>; return <Activity key={e.id} mode={e.id === cur.id ? 'visible' : 'hidden'}><div className={s.view} data-page={e.route.name}><Boundary><Suspense fallback={null}><P {...e.route.params} /></Suspense></Boundary></div></Activity> })}</>
}
function Header() {
  const route = useRoute(), index = useNav((x) => x.index), tabs = useHeader((x) => x.tabs), root = ROOTS.includes(route.name)
  const brand = useRef<HTMLDivElement>(null), bar = useRef<HTMLElement>(null), at = useNav((x) => x.stack[x.index].id)
  // 有内容从顶栏下面经过时，顶栏玻璃的投影加深。换页先归零，新页恢复滚动位置时会再触发一次 scroll
  useEffect(() => {
    const e = bar.current!; e.toggleAttribute('data-under', false)
    const f = (ev: Event) => { const t = ev.target as HTMLElement; if (t.clientHeight > innerHeight * .8 && !t.closest?.('section')) e.toggleAttribute('data-under', t.scrollTop > 24) }
    document.addEventListener('scroll', f, { capture: true, passive: true }); return () => document.removeEventListener('scroll', f, { capture: true })
  }, [at])
  // 进出动态页时，logo 和标签跟着 UP 卡一起滑，不跳
  const left = useRef<number>(undefined), rail = route.name === 'following'
  useLayoutEffect(() => { const el = brand.current!, x = el.offsetLeft; if (left.current !== undefined) slide(el, 0, { from: left.current - x }); const keep = () => { left.current = el.offsetLeft }; keep(); addEventListener('resize', keep); return () => removeEventListener('resize', keep) }, [rail])
  return <header ref={bar} className={s.top} data-topbar><div className={s.edge} aria-hidden /><div ref={brand} className={s.lead} data-lead>
    {!root && index > 0 && <div className={cx('clear', s.back)}><IconButton label="返回" onClick={nav.back}><ArrowLeft size={20} /></IconButton></div>}
    <div className={s.brand}><button className={s.logo} aria-label="回到首页" onClick={() => nav.go('home')}><svg width="79" height="36" viewBox="0 0 2240 1024" fill="var(--accent)" aria-hidden><path d={LOGO} /></svg></button>
    {tabs && <Tabs key={tabs.options.map((o) => o.value).join()} {...tabs} className={s.htabs} />}</div></div>
    <div className={s.search}><Suspense fallback={null}><SearchBox /></Suspense></div>
  </header>
}
function MessagePanel() {
  const params = usePanel((x) => x.messages), P = PAGES.messages, last = useRef(params), el = useRef<HTMLElement>(null)
  useDrawer(el, !!params, -500)
  if (params) last.current = params
  // 关的时候内容跟着面板一起滑出去，滑完再停
  const [keep, setKeep] = useState(!!params)
  useEffect(() => { if (params) return setKeep(true); const t = setTimeout(() => setKeep(false), 450); return () => clearTimeout(t) }, [params])
  const close = () => usePanel.setState({ messages: null })
  useEffect(() => { if (!params) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) close() }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [params])
  return <>{params && <div className={s.panelscrim} onPointerDown={close} />}<div className={s.panelclip}><section ref={el} className={cx('float', s.panel)} aria-label="消息">{last.current && <Activity mode={params || keep ? 'visible' : 'hidden'}><Boundary><Suspense fallback={null}><P {...last.current} /></Suspense></Boundary></Activity>}</section></div></>
}
/** 侧键和 Alt+左：消息面板开着时先由它退一层，页面不动 */
const back = () => { if (!usePanel.getState().messages || window.dispatchEvent(new Event('nav:back', { cancelable: true }))) nav.back() }
/** 两个窗口共用：主题、缩放、快捷键、跨窗口跳转 */
function useApp() {
  const theme = useSettings((x) => x.theme), zoom = useSettings((x) => x.zoom)
  useLayoutEffect(() => followTheme(theme), [theme])
  useEffect(() => { const st = document.documentElement.style as any; st.zoom = String(zoom); st.setProperty('--zoom', String(zoom)) }, [zoom])
  useEffect(() => {
    const offs = [window.bili.on('link', (u: string) => void openLink(u)), window.bili.on('nav', (d: string) => (d === 'back' ? back() : nav.forward())), window.bili.on('route', (r: Route) => { usePanel.setState({ messages: null }); nav.to(r) })]
    const key = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); back() } else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); nav.forward() }
      else if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); document.querySelector<HTMLInputElement>('[data-topbar] input')?.focus() }
    }
    // 改窗口大小时侧栏选中块不做滑动
    let rz = 0
    const size = () => { const d = document.documentElement.dataset; d.resizing = ''; clearTimeout(rz); rz = window.setTimeout(() => { delete d.resizing }, 150) }
    addEventListener('keydown', key); addEventListener('resize', size)
    return () => { removeEventListener('resize', size); offs.forEach((f) => f()); removeEventListener('keydown', key) }
  }, [])
}
export function App() {
  useApp()
  useEffect(startNow, [])
  const rail = useRoute().name === 'following'
  return <div className={s.app} data-rail={rail || undefined}>
    <main className={s.main}><Views /></main>
    <Header /><UpRail /><MessagePanel /><Sidebar /><WindowButtons />
    {GLOBALS.map((G, i) => <Boundary key={i}><G /></Boundary>)}
    <Hosts />
  </div>
}
/** 独立播放窗口：只有标题行和播放页。html[data-player-fill] 时标题行收起（网页全屏、全屏） */
export function PlayerApp() {
  useApp()
  const { stack, index } = useNav(), route = stack[index].route, [ready, set] = useState(false), vod = usePlayer((x) => x.target?.title), live = useWindowTitle(), inRoom = route.name === 'room', title = inRoom ? live.title : vod
  useEffect(() => { void window.bili.invoke<Route | null>('window:ready').then((r) => { if (r) useNav.setState({ stack: [{ id: 0, route: r }], index: 0 }); set(true) }); return window.bili.on('player:closed', () => { player.close(); useNav.setState({ stack: [{ id: 0, route: { name: 'video', params: { bvid: '' } } }], index: 0 }) }) }, [])
  const vCover = usePlayer((x) => x.target?.cover), vId = usePlayer((x) => x.target?.bvid), vOn = usePlayer((x) => x.playing)
  const cover = inRoom ? live.cover : vCover, bvid = inRoom ? undefined : vId, playing = inRoom ? !!live.playing : vOn
  useEffect(() => { document.title = title ?? live.title ?? '哔哩哔哩' }, [title, live.title])
  useEffect(() => { void window.bili.invoke('window:now', title ? { title, cover, playing, bvid } : null) }, [title, cover, playing, bvid])
  useEffect(() => window.bili.on('player:toggle', () => { const { route } = useNav.getState().stack[useNav.getState().index]; if (route.name === 'room') useWindowTitle.getState().toggle?.(); else player.toggle() }), [])
  const blank = !ready || (route.name === 'video' && !route.params.bvid)
  return <div className={cx('on-glass', s.pwin)}>
    <CoverGlow cover={blank ? undefined : cover} />
    <header className={s.pbar}>{index > 0 && <IconButton small label="上一个视频" onClick={nav.back}><ArrowLeft size={16} /></IconButton>}<span className="clamp1">{title ?? live.title}</span></header>
    <WindowButtons small />
    <main className={s.pmain}>{!blank && <Views keep={1} />}</main>
    {GLOBALS.map((G, i) => <Boundary key={i}><G /></Boundary>)}
    <Hosts />
  </div>
}
