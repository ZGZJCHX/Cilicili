import { create } from 'zustand'
import type { Route, RouteName, Routes } from './types'

export interface Entry { id: number; route: Route }
interface NavState { stack: Entry[]; index: number }
let seq = 1
/** 这个窗口是不是独立播放窗口（视频、番剧、直播间在里面打开） */
export const IS_PLAYER = new URLSearchParams(location.search).get('window') === 'player'
export const PLAYER_ROUTES: RouteName[] = ['video', 'season', 'room']
/** 消息是从侧栏旁滑出的面板，不占页面历史 */
export const usePanel = create<{ messages: null | Routes['messages'] }>(() => ({ messages: null }))
/** 左侧导航的一级页面：从侧栏点进来时回到已有的那一份，保留滚动位置 */
export const ROOTS: RouteName[] = ['home', 'following', 'bangumi', 'live', 'library', 'creator', 'messages', 'settings']
export const useNav = create<NavState>(() => ({ stack: [{ id: seq++, route: (IS_PLAYER ? { name: 'video', params: { bvid: '' } } : { name: new URLSearchParams(location.search).get('start') ?? 'home', params: {} }) as Route }], index: 0 }))
const same = (a: Route, b: Route) => a.name === b.name && JSON.stringify(a.params) === JSON.stringify(b.params)
type Args<K extends RouteName> = {} extends Routes[K] ? [params?: Routes[K]] : [params: Routes[K]]

export const nav = {
  go<K extends RouteName>(name: K, ...[params]: Args<K>) {
    const route = { name, params: params ?? {} } as Route
    // 视频类去播放窗口，其余回主窗口
    if (PLAYER_ROUTES.includes(name) !== IS_PLAYER) return void window.bili.invoke(IS_PLAYER ? 'window:main' : 'window:player', route)
    if (name === 'messages') return usePanel.setState({ messages: route.params as Routes['messages'] })
    const { stack, index } = useNav.getState()
    if (same(stack[index].route, route)) { window.dispatchEvent(new CustomEvent('nav:again', { detail: name })); return }
    // 一级页面复用旧条目的 id，这样组件和滚动位置都还在
    const old = ROOTS.includes(name) ? [...stack].reverse().find((e) => e.route.name === name) : undefined
    const next = [...stack.slice(0, index + 1), { id: old?.id ?? seq++, route }].slice(-60)
    useNav.setState({ stack: next, index: next.length - 1 })
  },
  /** 改当前页参数而不新增历史（切标签、切分P） */
  replace<K extends RouteName>(name: K, ...[params]: Args<K>) {
    if (name === 'messages') return usePanel.setState({ messages: (params ?? {}) as Routes['messages'] })
    const { stack, index } = useNav.getState()
    const s = [...stack]; s[index] = { id: s[index].id, route: { name, params: params ?? {} } as Route }
    useNav.setState({ stack: s })
  },
  to: (r: Route) => (nav.go as any)(r.name, r.params),
  back() { const { index } = useNav.getState(); if (index > 0) useNav.setState({ index: index - 1 }) },
  forward() { const { index, stack } = useNav.getState(); if (index < stack.length - 1) useNav.setState({ index: index + 1 }) },
}
;(window as any).__nav = nav
export const useRoute = () => useNav((s) => s.stack[s.index].route)

/** 顶栏标签由当前页面提供；页面隐藏时自动撤下 */
export interface HeaderTab { value: string; label: string; count?: number | string }
export const useHeader = create<{ tabs: { value: string; options: HeaderTab[]; onChange(v: string): void } | null }>(() => ({ tabs: null }))
/** 直播间登记自己的标题、封面、播放状态（点播直接取播放器的），标题行、侧栏小卡和背景颜色都用它 */
export const useWindowTitle = create<{ title?: string; cover?: string; playing?: boolean; toggle?(): void }>(() => ({}))
