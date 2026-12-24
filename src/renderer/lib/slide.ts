/** 抽屉滑动：临界阻尼弹簧，不回弹。滑到一半反向时接着当前位置和速度走。
 *  曲线提前算成关键帧交给合成线程播，不占主线程，停下后零开销。 */
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { isIdle } from './idle'
interface S { from: number; to: number; v: number; t: number; w: number; a?: Animation }
const live = new WeakMap<Element, S>()
const at = (s: S, t: number) => { const e = s.from - s.to, c = s.v + s.w * e, k = Math.exp(-s.w * t); return [s.to + (e + c * t) * k, (c - s.w * (e + c * t)) * k] }
/** 横向移到 to（像素，相对布局位置）。from 不给就从当前位置出发 */
export function slide(el: HTMLElement, to: number, { from, response = .28, onRest }: { from?: number; response?: number; onRest?(): void } = {}) {
  const old = live.get(el)
  let x = old?.to ?? 0, v = 0
  if (old?.a) { [x, v] = at(old, (performance.now() - old.t) / 1000); old.a.onfinish = null; old.a.cancel() }
  if (from !== undefined) x = from
  const s: S = { from: x, to, v, t: performance.now(), w: (2 * Math.PI) / response }
  live.set(el, s)
  el.style.translate = to ? `${to}px 0` : ''
  if (Math.abs(x - to) < .5 || isIdle() || matchMedia('(prefers-reduced-motion: reduce)').matches) return onRest?.()
  let d = .1; while (d < 1.2 && Math.abs(at(s, d)[0] - to) > .4) d += .02
  const n = Math.ceil(d * 60)
  s.a = el.animate(Array.from({ length: n + 1 }, (_, i) => ({ translate: `${i === n ? to : at(s, (d * i) / n)[0]}px 0` })), { duration: d * 1000 })
  s.a.onfinish = () => { s.a = undefined; onRest?.() }
}
/** open 为假时停在 closed 像素处并隐藏（隐藏后不参与绘制和焦点） */
export function useDrawer(ref: RefObject<HTMLElement | null>, open: boolean, closed: number) {
  const first = useRef(true)
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return
    if (open) el.style.visibility = 'visible'
    const hide = () => { if (!open) el.style.visibility = 'hidden' }
    if (first.current) { first.current = false; slide(el, open ? 0 : closed, { from: open ? 0 : closed, onRest: hide }) } else slide(el, open ? 0 : closed, { onRest: hide })
  }, [open])
}
