/** 深浅色：写到 html[data-theme]。用户点击切换时，新颜色从点的位置扩散到整个窗口；
 *  跟随系统自动变、播放窗口、减少动态效果、让路和安静时直接切 */
import { create } from 'zustand'
import type { Settings } from '@shared/ipc'
import { IS_PLAYER } from './nav'
const root = document.documentElement
/** 已经画到界面上的深浅色。设置先变、界面后变，中间差一两帧 */
export const useDark = create(() => root.dataset.theme !== 'light')

// 最近一次点击。设置要经主进程回来才生效，那时已经拿不到事件了
let hit: { x: number; y: number; t: number } | undefined
const mark = (x: number, y: number) => { hit = { x, y, t: performance.now() } }
const center = (e: Element) => { const r = e.getBoundingClientRect(); mark(r.x + r.width / 2, r.y + r.height / 2) }
// 键盘触发的 click 的 detail 是 0，没有坐标
addEventListener('click', (e) => { if (e.detail) mark(e.clientX, e.clientY); else if (e.target instanceof Element) center(e.target) }, true)

const put = (dark: boolean) => {
  root.dataset.theming = ''; root.dataset.theme = dark ? 'dark' : 'light'
  void getComputedStyle(root).color; void document.body.offsetWidth // 先按新颜色算完样式，再恢复颜色过渡
  delete root.dataset.theming
  useDark.setState(dark, true); window.bili.win.setDark(dark)
}
let want: boolean | undefined
function setDark(dark: boolean, auto: boolean) {
  const first = want === undefined, from = hit
  if (want === dark) return
  want = dark; hit = undefined
  const calm = 'idle' in root.dataset || 'still' in root.dataset || matchMedia('(prefers-reduced-motion: reduce)').matches
  if (first || auto || IS_PLAYER || calm || !from || performance.now() - from.t > 1000) return put(dark)
  // 圆心和半径都用百分比，不受界面缩放影响；半径的 100% 是对角线除以根号 2
  const { x, y } = from, w = innerWidth, h = innerHeight
  const at = `${(x / w) * 100}% ${(y / h) * 100}%`, far = (Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) / Math.hypot(w, h)) * Math.SQRT2 * 100
  // 连点时浏览器会让上一次立刻到位；被跳过的那次也会执行回调，所以取最新的 want
  const vt = document.startViewTransition(() => put(want!))
  vt.ready.then(() => { root.animate({ clipPath: [`circle(0% at ${at})`, `circle(${far}% at ${at})`] }, { duration: 450, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' }) }).catch(() => {})
  vt.finished.catch(() => {})
}
/** 按设置切换，并跟随系统变化。返回取消函数 */
export function followTheme(theme: Settings['theme']) {
  const mq = matchMedia('(prefers-color-scheme: dark)')
  const apply = (auto: boolean) => setDark(theme === 'system' ? mq.matches : theme === 'dark', auto)
  const change = () => apply(true)
  apply(false); mq.addEventListener('change', change)
  return () => mq.removeEventListener('change', change)
}
