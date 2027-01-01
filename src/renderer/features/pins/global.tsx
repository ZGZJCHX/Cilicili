import { cssZoom } from '@/lib/settings'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, GripVertical, Pin as PinIcon, RotateCcw, Undo2, X } from 'lucide-react'
import { pinsApi, usePins, type Pin } from '@/lib/pins'
import { Avatar, Button, Dialog, Empty, Grow, IconButton, toastError } from '@/ui'
import { FollowList } from './FollowList'
import { Recommended } from './Recommended'
import s from './pins.module.css'

const same = (a: Pin[], b: Pin[]) => a.length === b.length && a.every((x, i) => x.mid === b[i].mid)
export default function PinsManager() {
  const [open, setOpen] = useState(false)
  useEffect(() => { const f = () => setOpen(true); addEventListener('pins:manage', f); return () => removeEventListener('pins:manage', f) }, [])
  return open ? <Manager onClose={() => setOpen(false)} /> : null
}
function Manager({ onClose }: { onClose(): void }) {
  const pins = usePins((x) => x.pins)
  const [past, setPast] = useState<Pin[][]>([]), [busy, setBusy] = useState(false)
  const apply = (next: Pin[]) => { const now = usePins.getState().pins; if (same(now, next)) return; setPast((p) => [...p.slice(-49), now]); pinsApi.set(next) }
  const undo = () => { if (!past.length) return; pinsApi.set(past[past.length - 1]); setPast(past.slice(0, -1)) }
  const toggle = (p: Pin) => apply(pins.some((x) => x.mid === p.mid) ? pins.filter((x) => x.mid !== p.mid) : [...pins, p])
  const reset = async () => { setBusy(true); try { apply(await pinsApi.defaults()) } catch (e) { toastError(e) } finally { setBusy(false) } }
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.ctrlKey && e.key.toLowerCase() === 'z' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); undo() } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) })
  return <Dialog open onClose={onClose} title="固定的 UP" width={960} footer={<>
    <Button kind="ghost" icon={<RotateCcw size={16} />} busy={busy} onClick={reset}>恢复默认</Button><Button kind="ghost" disabled={!pins.length} onClick={() => apply([])}>清空</Button><Grow />
    <Button icon={<Undo2 size={16} />} disabled={!past.length} onClick={undo}>撤销</Button><Button kind="primary" onClick={onClose}>完成</Button></>}>
    <div className={s.body}><Recommended pins={pins} onPin={toggle} /><div className={s.cols}>
      <FollowList selected={new Set(pins.map((x) => x.mid))} onToggle={toggle} on={<><Check size={16} />已固定</>} off={<><PinIcon size={16} />固定</>} />
      <div className={s.pane}><h3 className={s.h}>已固定 <small className="num">{pins.length}</small></h3><Pinned pins={pins} onChange={apply} /></div>
    </div></div>
  </Dialog>
}

const H = 48
interface Drag { from: number; to: number; dy: number }
/** 拖动排序；焦点在把手上时按上下键移动，Delete 移除 */
function Pinned({ pins, onChange }: { pins: Pin[]; onChange(p: Pin[]): void }) {
  const box = useRef<HTMLDivElement>(null), refocus = useRef(0)
  const [drag, setDrag] = useState<Drag | null>(null)
  const move = (from: number, to: number) => { const n = [...pins]; n.splice(to, 0, ...n.splice(from, 1)); onChange(n) }
  const remove = (mid: number) => onChange(pins.filter((x) => x.mid !== mid))
  useLayoutEffect(() => { if (refocus.current) { box.current?.querySelector<HTMLElement>(`[data-grip="${refocus.current}"]`)?.focus(); refocus.current = 0 } }, [pins])

  const start = (e: React.PointerEvent<HTMLElement>, from: number) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('[data-remove]')) return
    const el = e.currentTarget, list = box.current!, z = cssZoom(), y0 = e.clientY / z + list.scrollTop
    let y = e.clientY, cur: Drag = { from, to: from, dy: 0 }, raf = 0
    el.setPointerCapture(e.pointerId)
    const step = () => {
      const r = list.getBoundingClientRect()
      if (y < r.top + 32) list.scrollTop -= 8; else if (y > r.bottom - 32) list.scrollTop += 8
      const dy = Math.max(-from * H, Math.min((pins.length - 1 - from) * H, y / z + list.scrollTop - y0))
      if (dy !== cur.dy) { cur = { from, dy, to: from + Math.round(dy / H) }; setDrag(cur) }
      raf = requestAnimationFrame(step)
    }
    const onMove = (ev: PointerEvent) => { y = ev.clientY; if (!raf && Math.abs(y - e.clientY) > 3) raf = requestAnimationFrame(step) }
    const end = (ev: PointerEvent) => {
      cancelAnimationFrame(raf); setDrag(null)
      el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end)
      if (ev.type === 'pointerup' && cur.to !== from) move(from, cur.to)
    }
    el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end)
  }
  const key = (e: React.KeyboardEvent, i: number, mid: number) => {
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? pins.length - 1 : null
    if (to !== null) { e.preventDefault(); if (to >= 0 && to < pins.length && to !== i) { refocus.current = mid; move(i, to) } }
    if (e.key === 'Delete') { e.preventDefault(); refocus.current = pins[i + 1]?.mid ?? pins[i - 1]?.mid ?? 0; remove(mid) }
  }
  const shift = (i: number) => (!drag ? 0 : i === drag.from ? drag.dy : i > drag.from && i <= drag.to ? -H : i < drag.from && i >= drag.to ? H : 0)
  return <div ref={box} className={s.list}>
    {!pins.length && <Empty title="还没有固定的 UP"><p>从左边选几位，他们会出现在侧栏。</p></Empty>}
    {pins.map((p, i) => <div key={p.mid} className={s.pin} data-drag={drag?.from === i || undefined} data-sorting={drag ? '' : undefined} style={{ transform: drag ? `translateY(${shift(i)}px)` : undefined }} onPointerDown={(e) => start(e, i)}>
      <button type="button" data-grip={p.mid} className={s.grip} aria-label={`${p.name}，第 ${i + 1} 位，按上下键移动`} onKeyDown={(e) => key(e, i, p.mid)}><GripVertical size={16} /></button>
      <Avatar src={p.face} size={30} /><span className="clamp1">{p.name}</span><span data-remove=""><IconButton small label={`移除 ${p.name}`} onClick={() => remove(p.mid)}><X size={15} /></IconButton></span>
    </div>)}
  </div>
}
