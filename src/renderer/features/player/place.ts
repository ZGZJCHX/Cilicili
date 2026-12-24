/** 播放器放在哪：播放页的位置，或占满窗口的舞台（网页全屏、全屏）。搬动用 moveBefore，画面和声音都不断。 */
import { useNav } from '@/lib/nav'
import { player, usePlayer, type PlayTarget } from '@/lib/player-bus'
import type { Route } from '@/lib/types'
import { video } from './core'
import { ui, useUi } from './state'

export const host = document.createElement('div')
let slots: HTMLElement[] = [], park: HTMLElement | null = null, stage: HTMLElement | null = null, leaveT = 0, resume = false
export function setHomes(p: HTMLElement, st: HTMLElement) { park = p; stage = st; if (!host.isConnected) p.append(host); arrange() }

function matches(t: PlayTarget, r: Route) {
  if (t.route.name !== r.name) return false
  const a = t.route.params as Record<string, unknown>, b = r.params as Record<string, unknown>
  return ['bvid', 'epId', 'seasonId'].every((k) => a[k] === undefined || b[k] === undefined || a[k] === b[k])
}
function move(to: HTMLElement | null) {
  if (!to || host.parentElement === to) return
  if (host.isConnected && to.isConnected && to.moveBefore) to.moveBefore(host, null)
  else { const on = !video.paused; to.append(host); if (on) void video.play().catch(() => {}) }
}
const big = () => { const l = usePlayer.getState().layout; return l === 'web' || l === 'full' }
/** 把播放器搬到现在该在的地方 */
export function arrange() { move(big() ? stage : slots.at(-1) ?? park) }

export function registerSlot(el: HTMLElement) {
  slots.push(el); clearTimeout(leaveT)
  const { target } = usePlayer.getState(), now = useNav.getState(), route = now.stack[now.index].route
  // 换到另一个视频的页面：它的数据还没到，先停下旧的，别让旧画面出现在新页面里
  if (target && !matches(target, route)) { resume = !video.paused; video.pause(); ui({ stale: true }) }
  arrange()
  return () => {
    slots = slots.filter((x) => x !== el); arrange()
    clearTimeout(leaveT); leaveT = window.setTimeout(leave, 80)
  }
}
/** 确实离开了播放页（不是换成另一个播放页）：退出全屏并暂停；还没放起来的直接取消 */
function leave() {
  if (slots.length) return
  if (big()) setLayout('normal')
  if (!usePlayer.getState().target) return
  if (useUi.getState().loading && video.paused) player.close(); else video.pause()
}
usePlayer.subscribe((a, b) => {
  if (a.target !== b.target) { if (a.target && a.target.cid === b.target?.cid && resume) void video.play().catch(() => {}); resume = false }
  if (a.layout === b.layout) return
  arrange()
  // 外壳据此收起标题行
  if (big()) document.documentElement.dataset.playerFill = ''; else delete document.documentElement.dataset.playerFill
  if ((a.layout === 'full') !== (b.layout === 'full')) void window.bili.win.setFullscreen(a.layout === 'full')
})

let before: 'normal' | 'wide' | 'web' = 'normal'
export function setLayout(l: 'normal' | 'wide' | 'web' | 'full') {
  const cur = usePlayer.getState().layout
  if (cur === l) return
  if (l === 'full') before = cur as typeof before
  usePlayer.setState({ layout: l })
}
/** 再按一次回到原来的样子 */
export const toggleLayout = (l: 'wide' | 'web' | 'full') => { const cur = usePlayer.getState().layout; setLayout(cur === l ? (l === 'full' ? before : 'normal') : l) }
window.bili.on('win:fullscreen', (on: boolean) => { if (!on && usePlayer.getState().layout === 'full') setLayout(before) })
