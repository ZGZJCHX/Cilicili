import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Maximize, Minimize, Pause, PictureInPicture2, Play, RotateCw, AppWindow, Volume1, Volume2, VolumeX, PanelRightClose, PanelRightOpen } from 'lucide-react'
import { Button, IconButton, Slider, Spinner, cx, openMenu } from '@/ui'
import { createDanmaku, type DanmakuEngine } from '@/features/danmaku/engine'
import { setSettings, useSettings } from '@/lib/settings'
import { useWindowTitle } from '@/lib/nav'
import { toLive, useStream } from './stream'
import s from './room.module.css'
import type { DmEvent } from './protocol'

export type PushDanmaku = (m: DmEvent, mine: boolean) => void
const QN_KEY = 'live.qn'

export function Player({ roomId, cover, liveNonce, pushRef, offline, onStatus, panel, onPanel }: { roomId: number; cover: string; /** 开播消息到达时递增 */ liveNonce: number; pushRef: { current: PushDanmaku | null }; offline: ReactNode; onStatus(off: boolean): void; panel: boolean; onPanel(): void }) {
  const box = useRef<HTMLDivElement>(null), video = useRef<HTMLVideoElement>(null), layer = useRef<HTMLDivElement>(null)
  const engine = useRef<DanmakuEngine | null>(null)
  const volume = useSettings((x) => x.volume), muted = useSettings((x) => x.muted), codec = useSettings((x) => x.codec), dm = useSettings((x) => x.danmaku)
  const [qn, setQn] = useState(() => Number(localStorage.getItem(QN_KEY)) || 10000)
  const { status, message, info, reload, nextLine } = useStream(video, roomId, qn, codec)
  const [paused, setPaused] = useState(false)
  const [web, setWeb] = useState(false)
  const [full, setFull] = useState(false)
  const [idle, setIdle] = useState(false)
  const [vol, setVol] = useState(volume)
  const idleT = useRef(0), saveT = useRef(0)

  useEffect(() => { if (liveNonce) reload() }, [liveNonce])
  useEffect(() => { onStatus(status === 'offline') }, [status])
  useEffect(() => { setVol(volume) }, [volume])
  useEffect(() => { const v = video.current!; v.volume = vol; v.muted = muted }, [vol, muted])

  useEffect(() => {
    const d = (engine.current = createDanmaku(layer.current!, dm))
    d.setClock(() => ({ time: performance.now() / 1000, playing: !video.current?.paused, rate: 1 }))
    pushRef.current = (m, mine) => {
      if (video.current?.paused || document.hidden) return
      d.push({ id: m.id, time: 0, text: m.text, mode: m.mode, size: m.size, color: m.color, mine, image: m.image && { url: m.image.url, w: m.image.w, h: m.image.h } })
    }
    return () => { pushRef.current = null; d.destroy(); engine.current = null }
  }, [])
  useEffect(() => { engine.current?.setOptions(dm); engine.current?.setVisible(dm.on) }, [dm])

  const changeVolume = (v: number) => {
    const n = Math.min(1, Math.max(0, v))
    setVol(n); clearTimeout(saveT.current)
    saveT.current = window.setTimeout(() => void setSettings({ volume: n, muted: false }), 250)
    if (muted) void setSettings({ muted: false })
  }
  const toggle = () => { const v = video.current!; if (v.paused) { toLive(v); void v.play().catch(() => {}) } else v.pause() }
  useEffect(() => useWindowTitle.setState({ playing: status === 'playing' && !paused, toggle }), [status, paused])
  const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void box.current!.requestFullscreen() }
  const pip = () => { if (document.pictureInPictureElement) void document.exitPictureInPicture(); else void video.current!.requestPictureInPicture().catch(() => {}) }
  const refresh = () => { reload() }
  const poke = () => { setIdle(false); clearTimeout(idleT.current); idleT.current = window.setTimeout(() => setIdle(true), 2500) }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    const t = e.target as HTMLElement
    if (e.ctrlKey || e.altKey || e.metaKey || t.closest('input,textarea,[contenteditable],[role=dialog],[role=menu]')) return
    if (e.key === ' ' && t.closest('button')) return
    const k = e.key.toLowerCase()
    if (k === ' ') toggle()
    else if (k === 'f') toggleFull()
    else if (k === 't') setWeb((x) => !x)
    else if (k === 'w') { if (!web && !full) onPanel() }
    else if (k === 'm') void setSettings({ muted: !muted })
    else if (k === 'd') void setSettings({ danmaku: { on: !dm.on } })
    else if (k === 'r') refresh()
    else if (e.key === 'ArrowUp') changeVolume(vol + 0.05)
    else if (e.key === 'ArrowDown') changeVolume(vol - 0.05)
    else if (e.key === 'Escape' && web) setWeb(false)
    else return
    e.preventDefault(); poke()
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => keys.current(e)
    const fs = () => setFull(document.fullscreenElement === box.current)
    const off = window.bili.on('win:hidden', () => video.current?.pause())
    addEventListener('keydown', key); document.addEventListener('fullscreenchange', fs); poke()
    return () => {
      removeEventListener('keydown', key); document.removeEventListener('fullscreenchange', fs); off(); clearTimeout(idleT.current)
      if (document.pictureInPictureElement === video.current) void document.exitPictureInPicture().catch(() => {})
      if (document.fullscreenElement === box.current) void document.exitFullscreen().catch(() => {})
      setWeb(false)
    }
  }, [])

  // 播放窗口的标题行在网页全屏、全屏时收起
  useEffect(() => {
    if (!web && !full) return
    document.documentElement.dataset.playerFill = ''
    return () => { delete document.documentElement.dataset.playerFill }
  }, [web, full])

  const off = status === 'offline'
  const qName = info.qualities.find((q) => q.qn === info.current)?.name
  const VolIcon = muted || !vol ? VolumeX : vol < 0.5 ? Volume1 : Volume2
  return <div ref={box} className={cx(s.player, web && s.web, idle && !paused && status === 'playing' && s.idle)} data-shown={!(idle && !paused && status === 'playing') || undefined} onPointerMove={poke} onPointerLeave={() => setIdle(true)}>
    <video ref={video} playsInline onPlay={() => setPaused(false)} onPause={() => setPaused(true)} />
    <div ref={layer} className={s.layer} />
    <div className={s.hit} onClick={toggle} onDoubleClick={toggleFull} />
    {status === 'loading' && <div className={s.center}>{cover && <img className={s.poster} src={cover} alt="" />}<Spinner size={34} />{message && <p>{message}</p>}</div>}
    {(status === 'error' || status === 'blocked') && <div className={s.center}><p>{message}</p><Button onClick={reload}>重新连接</Button></div>}
    {off && <div className={s.offline}>{offline}{!panel && <Button className={s.reopen} small onClick={onPanel}>展开聊天</Button>}</div>}
    {!off && <div className={s.controls} data-theme="dark">
      <IconButton label={paused ? '播放' : '暂停'} onClick={toggle}>{paused ? <Play size={20} fill="currentColor" /> : <Pause size={20} fill="currentColor" />}</IconButton>
      <IconButton label="刷新 (R)" onClick={refresh}><RotateCw size={20} /></IconButton>
      <button type="button" className={s.liveChip} onClick={() => { toLive(video.current); void video.current?.play() }}><i />直播</button>
      <IconButton label={muted ? '取消静音 (M)' : '静音 (M)'} onClick={() => void setSettings({ muted: !muted })}><VolIcon size={20} /></IconButton>
      <div className={s.volume}><Slider label="音量" value={muted ? 0 : vol} onChange={changeVolume} /></div>
      <span className={s.grow} />
      <IconButton label={dm.on ? '关闭弹幕 (D)' : '打开弹幕 (D)'} className={s.dmsw} aria-pressed={dm.on} onClick={() => void setSettings({ danmaku: { on: !dm.on } })}><span>弹</span></IconButton>
      {info.lines > 1 && <Button kind="ghost" className={s.opt} onClick={nextLine} title={`${info.codec.toUpperCase()} 线路 ${info.line}/${info.lines}`}>换线</Button>}
      {qName && <Button kind="ghost" onClick={(e) => openMenu(e.currentTarget, info.qualities.map((q) => ({ label: q.name, on: q.qn === info.current, onClick: () => { localStorage.setItem(QN_KEY, String(q.qn)); setQn(q.qn) } })))}>{qName}</Button>}
      <IconButton className={s.opt} label="画中画" onClick={pip}><PictureInPicture2 size={20} /></IconButton>
      {!web && !full && <IconButton label={panel ? '收起聊天 (W)' : '展开聊天 (W)'} onClick={onPanel}>{panel ? <PanelRightClose size={20} /> : <PanelRightOpen size={20} />}</IconButton>}
      {!full && <IconButton label={web ? '退出网页全屏 (T)' : '网页全屏 (T)'} on={web} onClick={() => setWeb(!web)}><AppWindow size={20} /></IconButton>}
      <IconButton label={full ? '退出全屏 (F)' : '全屏 (F)'} onClick={toggleFull}>{full ? <Minimize size={20} /> : <Maximize size={20} />}</IconButton>
    </div>}
  </div>
}
