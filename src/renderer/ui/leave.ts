import { useLayoutEffect, type RefObject } from 'react'
import { flatNow } from './tilt'

/** 直接卸载的浮层（写成“条件 && <X/>”）也要有离场：卸载时原地留一个不能点的替身，带 data-leave 播完就撤。
 *  离场写成 [data-leave] 下的关键帧动画，不能用过渡：替身是新节点，没有“之前的样子” */
export function useGhost(ref: RefObject<HTMLElement | null>, on = true, ms = 120) {
  useLayoutEffect(() => {
    const e = ref.current; if (!on || !e) return
    return () => {
      const p = e.parentElement; if (!p || flatNow() || e.hasAttribute('data-leave') || !e.offsetWidth) return
      const g = e.cloneNode(true) as HTMLElement, from = [e, ...e.querySelectorAll('*')], to = [g, ...g.querySelectorAll('*')]
      // 别处靠 role 判断有没有弹窗开着，替身不算
      for (const x of to) { x.removeAttribute('role'); x.removeAttribute('id'); if (x instanceof HTMLImageElement) x.decoding = 'sync' }
      g.inert = true; g.ariaHidden = 'true'; g.dataset.leave = ''
      p.append(g)
      from.forEach((x, i) => { if (x.scrollTop) to[i].scrollTop = x.scrollTop })
      setTimeout(() => g.remove(), ms)
    }
  }, [on])
}
