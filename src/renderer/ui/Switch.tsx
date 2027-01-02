/** 开关。平时是白的圆块；按住就抬起来，变成比轨道还高的一片清玻璃，里面看得到轨道的颜色在边上折过来；颜色是一条渐变从左边滑进来，不是整体变色。
 *  尺寸、弹簧、次序照 iOS 26 的开关（docs/镜片与开关.md 第 4 节），按 50×24 缩小。能点也能拖。折射用的 --knob-lens 在 ui/glass.tsx。 */
import { useRef, useState } from 'react'
import { cssZoom } from '@/lib/settings'
import s from './Switch.module.css'

/** 圆块走多远、至少抬多久（点得再快也看得见）、鼠标挪不到这么多还算点一下 */
const RUN = 18, HOLD = 220, SLOP = 8
export function Switch({ on, onChange, label }: { on: boolean; onChange(v: boolean): void; label: string }) {
  const [up, setUp] = useState(false), [x, setX] = useState<number | null>(null), drag = useRef({ x: 0, t: 0, far: 0, at: null as number | null, moved: false, h: 0 })
  const lift = () => { clearTimeout(drag.current.h); drag.current.t = performance.now(); setUp(true) }
  const drop = () => { clearTimeout(drag.current.h); drag.current.h = window.setTimeout(() => setUp(false), Math.max(0, HOLD - (performance.now() - drag.current.t))) }
  const show = x === null ? on : x > RUN / 2
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={s.switch} data-on={show || undefined} data-up={up || undefined} data-drag={x !== null || undefined}
    onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); Object.assign(drag.current, { x: e.clientX, far: 0, at: null, moved: false }); lift() }}
    onPointerMove={(e) => { const g = drag.current; if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; const d = e.clientX - g.x; g.far = Math.max(g.far, Math.abs(d)); if (g.far < 3) return; g.at = Math.max(-3, Math.min(RUN + 3, (on ? RUN : 0) + d / cssZoom())); setX(g.at) }}
    // 位置从 ref 读：松手可能和最后一次移动挤在同一帧，那时 state 还没更新
    onPointerUp={() => { const g = drag.current, at = g.at; drop(); g.at = null; setX(null); if (at === null || g.far < SLOP) return; g.moved = true; setTimeout(() => { g.moved = false }); if (at > RUN / 2 !== on) onChange(!on) }}
    onPointerCancel={() => { drop(); drag.current.at = null; setX(null) }}
    onClick={() => { if (drag.current.moved) return; if (!up) { lift(); drop() } onChange(!on) }}>
    <i className={s.track} /><i className={s.knob} style={x === null ? undefined : { translate: `${x}px 0` }} />
  </button>
}
