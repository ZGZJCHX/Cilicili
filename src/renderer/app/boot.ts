/** 启动画面（index.html 里的 #boot）：首批内容到了就淡出并移除，两个窗口共用。
 *  只看页面上还有没有骨架，所以取数失败、没登录、空页面也会正常退场 */
import { isIdle } from '@/lib/idle'
import ui from '@/ui/ui.module.css'
const MIN = 500, MAX = 2500

/** 当前页已经画出来，而且上半屏没有骨架。首页列表末尾一直有骨架，不算 */
function ready() {
  const view = [...document.querySelectorAll<HTMLElement>('[data-page]')].find((e) => e.offsetHeight)
  if (!view?.childElementCount) return false
  return ![...view.querySelectorAll('.' + ui.sk)].some((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top < innerHeight / 2 })
}
export function startBoot() {
  const el = document.getElementById('boot')
  if (!el) return
  // 从画面真正露出来那一刻算起
  const from = performance.getEntriesByName('first-paint')[0]?.startTime ?? 0
  const t = setInterval(() => {
    const past = performance.now() - from
    if (past < MIN || (past < MAX && !ready())) return
    clearInterval(t)
    el.style.pointerEvents = 'none'; el.style.setProperty('-webkit-app-region', 'none')
    if (isIdle() || matchMedia('(prefers-reduced-motion: reduce)').matches) return el.remove()
    el.animate({ opacity: 0 }, { duration: 220, easing: 'ease-out', fill: 'forwards' }).onfinish = () => el.remove()
  }, 50)
}
