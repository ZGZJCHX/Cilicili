/** 让路模式：窗口不在前台且没有视频在播放（暂停不算）。规则在 src/main/idle.ts。
 *  - 定时任务一律用 every()，不要直接用 setInterval 轮询接口
 *  - 自己写的 requestAnimationFrame 循环，在 useIdle() 为真时停掉
 *  - CSS 动画、react-query 的 refetchInterval、封面悬停预览会自动停 */
import { create } from 'zustand'
import { focusManager } from '@tanstack/react-query'
const store = create<{ idle: boolean; still: boolean }>(() => ({ idle: false, still: false }))
export const useIdle = () => store((s) => s.idle)
/** 本窗口不在前台且自己没在播（别的窗口可能在播）：停装饰动画和封面预览 */
export const useStill = () => store((s) => s.idle || s.still)
export const isIdle = () => store.getState().idle
/** 每 ms 毫秒执行一次；让路时跳过，恢复后若已到期立刻补一次。background 只给"新私信提醒"这类后台也必须工作的小请求。返回取消函数 */
export function every(ms: number, fn: () => void, { background = false } = {}): () => void {
  let last = Date.now()
  const run = () => { if (isIdle() && !background) return; last = Date.now(); fn() }
  const t = setInterval(run, ms), off = store.subscribe((s, p) => { if (p.idle && !s.idle && Date.now() - last >= ms) run() })
  return () => { clearInterval(t); off() }
}
function set(idle: boolean) {
  store.setState({ idle })
  document.documentElement.toggleAttribute('data-idle', idle)
  focusManager.setFocused(!idle)
}
function setStill(still: boolean) { store.setState({ still }); document.documentElement.toggleAttribute('data-still', still) }
/** 任何 <video>/<audio> 真正在放就上报；带 data-preview 的悬停预览不算 */
export function startIdle() {
  let was = false
  const scan = () => {
    const on = [...document.querySelectorAll<HTMLMediaElement>('video,audio')].some((v) => !v.paused && !v.ended && !v.hasAttribute('data-preview'))
    if (on !== was) { was = on; void window.bili.invoke('idle:playing', on) }
  }
  for (const e of ['play', 'playing', 'pause', 'ended', 'emptied']) document.addEventListener(e, () => setTimeout(scan, 0), true)
  setInterval(() => { if (was) scan() }, 5000) // 播放中的元素被移除时不会有事件，兜底
  window.bili.on('idle', set); window.bili.on('still', setStill)
  void window.bili.invoke<{ idle: boolean; still: boolean }>('idle:state').then((s) => { set(s.idle); setStill(s.still) })
}
