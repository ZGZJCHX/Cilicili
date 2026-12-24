import { useLayoutEffect, useRef } from 'react'
import { registerSlot } from './place'
import s from './player.module.css'
/** 播放页里放播放器的位置（填满父元素，最下面 48px 是弹幕栏）。真正的播放器常驻在 global.tsx，进出页面时搬过来，不中断播放。 */
export function PlayerSlot() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => registerSlot(ref.current!), [])
  return <div ref={ref} className={s.slot}><div className={s.slotbox} /></div>
}
