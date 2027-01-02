import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { create } from 'zustand'
import { cx, Slider, usePresence } from '@/ui'
import { Pane } from '@/ui/videoGlass'
import { isHdr, useUi } from './state'
import { useState } from 'react'
import s from './player.module.css'
/** 同一时间只开一个；开着时控制条不自动隐藏 */
export const usePop = create<{ id: string }>(() => ({ id: '' }))
export const closePop = () => usePop.setState({ id: '' })
/** 播放器里的弹出面板。画在播放器内部，全屏时一样可见。悬停或点击打开 */
export function Pop({ id, trigger, label, children, className, bare }: { id: string; trigger: ReactNode; label: string; children: ReactNode; className?: string; bare?: boolean }) {
  const on = usePop((x) => x.id === id), [here, leave] = usePresence(on, 160), flat = useUi(isHdr), t = useRef(0), opened = useRef(0), box = useRef<HTMLDivElement>(null), wrap = useRef<HTMLDivElement>(null)
  const show = () => { clearTimeout(t.current); t.current = window.setTimeout(() => { if (usePop.getState().id !== id) opened.current = performance.now(); usePop.setState({ id }) }, usePop.getState().id ? 0 : 90) }
  // 面板里正在输入时，鼠标移开也不收
  const hide = () => { clearTimeout(t.current); t.current = window.setTimeout(() => { if (usePop.getState().id === id && !box.current?.contains(document.activeElement?.closest('input:not([type=range]),textarea') ?? null)) closePop() }, 220) }
  // 刚因悬停打开就点下去，意思还是"打开"，别又关上
  useEffect(() => () => { clearTimeout(t.current); if (usePop.getState().id === id) closePop() }, [id])
  useLayoutEffect(() => {
    const el = box.current, area = wrap.current?.closest('[data-area]')
    if (!on || !el || !area) return
    el.style.translate = '-50% 0'; el.style.animation = 'none'
    const k = el.offsetWidth / (el.getBoundingClientRect().width || 1), a = area.getBoundingClientRect(), r = el.getBoundingClientRect()
    const dx = r.right > a.right - 10 ? a.right - 10 - r.right : r.left < a.left + 10 ? a.left + 10 - r.left : 0
    el.style.translate = `calc(-50% + ${dx * k}px) 0`
    // 从按钮正上方长出来
    el.style.transformOrigin = `calc(50% - ${dx * k}px) 100%`; el.style.animation = ''
  }, [on])
  return <div ref={wrap} className={s.pop} onPointerEnter={(e) => e.pointerType === 'mouse' && show()} onPointerLeave={hide}>
    <button type="button" aria-label={label} aria-expanded={on} className={cx(s.cb, className)} onClick={() => { clearTimeout(t.current); if (on && performance.now() - opened.current < 500) return; usePop.setState({ id: on ? '' : id }) }}>{trigger}</button>
    {here && <div ref={box} className={cx('vglass', s.panel, bare && s.bare)} data-leave={leave || undefined} inert={leave}><Pane menu flat={flat} /><div className={s.scroll}>{children}</div></div>}
  </div>
}
/** 拖动时先在本地跟手，设置稍后落盘 */
export function Range({ name, value, min, max, step, show, onChange }: { name: string; value: number; min: number; max: number; step: number; show(v: number): string; onChange(v: number): void }) {
  const [v, set] = useState(value), t = useRef(0)
  useEffect(() => set(value), [value])
  return <div className={s.line}><span>{name}</span><Slider label={name} {...{ min, max, step }} value={v} onChange={(x) => { set(x); clearTimeout(t.current); t.current = window.setTimeout(() => onChange(x), 60) }} /><b className="num">{show(v)}</b></div>
}
