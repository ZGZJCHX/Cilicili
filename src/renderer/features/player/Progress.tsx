import { useEffect, useRef, useState } from 'react'
import { usePlayer } from '@/lib/player-bus'
import { duration as fmt } from '@/lib/format'
import { ahead, seek, video } from './core'
import { useUi, type Shot } from './state'
import s from './player.module.css'

function Preview({ shot, t }: { shot: Shot; t: number }) {
  // index[0] 是占位，第 k 帧覆盖 index[k+1] 起的一段
  let n = shot.index.findIndex((x, i) => x <= t && (shot.index[i + 1] ?? Infinity) > t)
  if (n < 0) n = shot.index.length - 1
  const per = shot.cols * shot.rows, k = Math.min(Math.max(0, n - 1), shot.images.length * per - 1), c = k % shot.cols, r = Math.floor((k % per) / shot.cols), url = shot.images[Math.floor(k / per)]
  const [got, set] = useState({ url: '', rows: shot.rows }), last = useRef<React.CSSProperties>(undefined), ready = got.url === url, rows = got.rows
  useEffect(() => { let on = true; const i = new Image(); i.onload = () => { if (on) set({ url, rows: Math.max(1, Math.round(i.naturalHeight / ((i.naturalWidth / shot.cols) * (shot.h / shot.w)))) }) }; i.src = url; return () => { on = false } }, [url, shot])
  const tall = shot.h > shot.w
  // 换到下一张拼图、还没下完时，先留着上一帧，不闪黑
  if (ready) last.current = { backgroundImage: `url(${url})`, backgroundSize: `${shot.cols * 100}% ${rows * 100}%`, backgroundPosition: `${(c / (shot.cols - 1)) * 100}% ${rows > 1 ? (r / (rows - 1)) * 100 : 0}%` }
  return last.current ? <div className={s.thumb} data-tall={tall || undefined} style={{ aspectRatio: `${shot.w}/${shot.h}`, ...last.current }} /> : null
}
/** 进度条。自己用 rAF 直接改 DOM，只在控制条可见且在播放时跑 */
export function Progress({ shown }: { shown: boolean }) {
  const root = useRef<HTMLDivElement>(null), done = useRef<HTMLElement>(null), buf = useRef<HTMLElement>(null), knob = useRef<HTMLElement>(null)
  const dur = usePlayer((x) => x.duration), playing = usePlayer((x) => x.playing), chapters = useUi((x) => x.chapters), shot = useUi((x) => x.shot)
  const drag = useRef<number | null>(null), [hover, setHover] = useState<number | null>(null)
  const draw = () => {
    const d = usePlayer.getState().duration, w = root.current?.offsetWidth ?? 0
    if (!d || !w || !done.current || !buf.current || !knob.current) return
    const t = drag.current ?? video.currentTime, a = ahead(), x = Math.round((t / d) * w * devicePixelRatio) / devicePixelRatio
    if (done.current.dataset.x !== String(x)) { done.current.dataset.x = String(x); done.current.style.width = knob.current.style.left = x + 'px'; root.current!.parentElement!.setAttribute('aria-valuenow', String(Math.round(t))) }
    const b = Math.min(100, ((video.currentTime + (a > 20 && video.paused ? a - 20 : a)) / d) * 100).toFixed(1) + '%'
    if (buf.current.dataset.b !== b) { buf.current.dataset.b = b; buf.current.style.width = b }
  }
  useEffect(() => {
    draw()
    if (!shown) return
    const off = usePlayer.subscribe(() => { if (!playing) draw() }), prog = () => draw()
    video.addEventListener('progress', prog); video.addEventListener('seeking', prog); addEventListener('resize', prog)
    let id = 0
    if (playing) { const loop = () => { draw(); id = requestAnimationFrame(loop) }; id = requestAnimationFrame(loop) }
    return () => { off(); cancelAnimationFrame(id); video.removeEventListener('progress', prog); video.removeEventListener('seeking', prog); removeEventListener('resize', prog) }
  }, [shown, playing, dur])
  const at = (e: React.PointerEvent) => { const r = root.current!.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * dur }
  const ch = hover === null ? null : chapters.find((c) => hover >= c.from && hover < c.to)
  return <div className={s.progress} role="slider" tabIndex={-1} aria-label="播放进度" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuetext={hover === null ? undefined : fmt(hover)}
    onPointerMove={(e) => { const t = at(e); setHover(t); if (drag.current !== null) { drag.current = t; draw() } }}
    onPointerLeave={() => { if (drag.current === null) setHover(null) }}
    onPointerDown={(e) => { if (e.button || !dur) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = at(e); setHover(drag.current); draw() }}
    onPointerUp={(e) => { if (drag.current === null) return; const t = at(e); drag.current = null; seek(t); draw(); if (!e.currentTarget.matches(':hover')) setHover(null) }}
    onPointerCancel={() => { drag.current = null; setHover(null); draw() }}>
    <div ref={root} className={s.rail}>
      <i ref={buf} className={s.buf} />{hover !== null && dur > 0 && <i className={s.ghost} style={{ width: (hover / dur) * 100 + '%' }} />}<i ref={done} className={s.done} />
      {dur > 0 && chapters.slice(1).map((c) => <i key={c.from} className={s.mark} style={{ left: (c.from / dur) * 100 + '%' }} />)}
    </div>
    <i ref={knob} className={s.knob} />
    {hover !== null && dur > 0 && <div className={s.tipbox} style={{ '--x': (hover / dur) * 100 + '%', '--w': shot ? (shot.h > shot.w ? 'calc(var(--tw) / 4)' : 'calc(var(--tw) / 2)') : '30px' } as React.CSSProperties}>{shot && <Preview shot={shot} t={hover} />}{ch && <span className="clamp1">{ch.title}</span>}<b className="num">{fmt(hover)}</b></div>}
  </div>
}
