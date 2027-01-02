/** 常驻的播放器。界面用 portal 画进一个固定的 host 元素，host 在播放页和铺满窗口的舞台之间搬动。 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Camera, Copy, PictureInPicture2, ExternalLink, Heart, Link2, Play, Repeat, RotateCcw, SkipForward, SlidersHorizontal, UserX, MessageSquareOff, X } from 'lucide-react'
import { IS_PLAYER } from '@/lib/nav'
import { usePlayer } from '@/lib/player-bus'
import { useSettings } from '@/lib/settings'
import { img, duration as fmt } from '@/lib/format'
import { Button, cx, openMenu, Spinner, toast } from '@/ui'
import { boot, capture, freezeFrame, go, pip, retry, seek, setBoost, setLoop, setVolume, toggle, video } from './core'
import { blockDanmaku, dmAt, likeDanmaku, mountDanmaku } from './dmlayer'
import { bindKeys, onKeyActivity } from './keys'
import { host, setHomes, toggleLayout } from './place'
import { closePop, Pop, usePop } from './Pop'
import { Controls, DmSwitch } from './Controls'
import { DmInput } from './DmInput'
import { DanmakuPanel } from './Panels'
import { isHdr, ui, useUi } from './state'
import { Pane } from '@/ui/videoGlass'
import s from './player.module.css'

function Subtitles() {
  const id = useUi((x) => x.subtitleId), sub = useUi((x) => x.subtitles.find((y) => y.id === id)), st = useSettings((x) => x.subtitle)
  const [text, set] = useState('')
  useEffect(() => {
    set(''); if (!sub) return
    let on = true, body: { from: number; to: number; content: string }[] = [], t = 0
    void window.bili.request({ url: sub.url }).then((r) => { if (!on) return; const b = (r.body as any)?.body; if (!Array.isArray(b)) return toast('字幕没能加载出来', { bad: true }); body = b })
    const draw = () => { const n = video.currentTime; set(body.filter((l) => n >= l.from && n < l.to).map((l) => l.content).join('\n')) }
    const run = () => { clearInterval(t); draw(); if (!video.paused) t = window.setInterval(draw, 100) }
    const evs = ['play', 'pause', 'seeked'] as const
    evs.forEach((e) => video.addEventListener(e, run)); run()
    return () => { on = false; clearInterval(t); evs.forEach((e) => video.removeEventListener(e, run)) }
  }, [sub])
  return text ? <div className={s.sub}><span style={{ fontSize: `calc(clamp(15px, 2.7cqw, 44px) * ${st.scale})`, background: `rgb(0 0 0 / ${st.background})` }}>{text}</span></div> : null
}
function Skip() {
  const flat = useUi(isHdr), skips = useUi((x) => x.skips), hit = usePlayer((x) => skips.find((k) => x.time >= k.from && x.time < Math.min(k.to - 2, k.from + 12)))
  return hit ? <Button className={cx('vglass', s.skip)} onClick={() => seek(hit.to)}><Pane flat={flat} />{hit.text}</Button> : null
}
/** 点开先铺封面，首帧到了 120ms 淡出；大图没到时先用列表里已经下好的那张（尺寸和 VideoCard 一致）；淡完就拿掉，不留一层在视频上面 */
function Cover() {
  const loading = useUi((x) => x.loading), stale = useUi((x) => x.stale), error = useUi((x) => !!x.error), pic = usePlayer((x) => x.target?.cover)
  const on = loading || stale || error, [there, set] = useState(on)
  useEffect(() => { if (on) return set(true); const t = setTimeout(() => set(false), 140); return () => clearTimeout(t) }, [on])
  return on || there ? <div className={s.cover} data-off={!on || undefined} data-dim={error || undefined} style={pic && !stale ? { backgroundImage: `url(${img(pic, 1280)}),url(${img(pic, 340, 191)})` } : undefined} /> : null
}
function Center() {
  const { loading, waiting, offline, switching, error, ended, stale, preview } = useUi(), t = usePlayer((x) => x.target), playing = usePlayer((x) => x.playing), auto = useSettings((x) => x.autoplay)
  // 短暂的缓冲不闪转圈
  const busy = (loading || waiting || stale) && !error, [slow, setSlow] = useState(false)
  useEffect(() => { setSlow(false); if (!busy) return; const h = setTimeout(() => setSlow(true), loading ? 250 : 500); return () => clearTimeout(h) }, [busy, loading])
  if (error) return <div className={s.over}><div className={s.err}><h3>{error.title}</h3><p>{error.text}</p><div>{error.login ? <Button kind="primary" onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button> : error.retry && <Button kind="primary" icon={<RotateCcw size={16} />} onClick={retry}>重试</Button>}{t && <Button icon={<ExternalLink size={16} />} onClick={() => window.bili.openExternal(t.kind === 'pgc' ? `https://www.bilibili.com/bangumi/play/ep${t.epId}` : `https://www.bilibili.com/video/${t.bvid}`)}>在浏览器打开</Button>}</div></div></div>
  if (busy && (loading || stale || !ended)) return slow ? <div className={s.spin}><p><Spinner size={32} /><span>{offline || !navigator.onLine ? '网络断了，正在重连' : switching ? '这条线路太慢，正在换线' : loading || stale ? '正在加载' : '正在缓冲'}</span></p></div> : null
  if (ended) return <div className={s.replay}><div><button type="button" onClick={toggle}><RotateCcw size={26} />重新播放</button>{t?.next && <button type="button" onClick={() => void go('next')}><SkipForward size={26} fill="currentColor" />下一个</button>}</div>{preview && <small>试看结束了，完整版需要大会员或购买</small>}</div>
  return !playing && !auto && !video.played.length ? <button type="button" aria-label="播放" className={s.bigplay} onClick={toggle}><Play size={34} fill="currentColor" /></button> : null
}
function Notices() {
  const flat = useUi(isHdr), resumed = useUi((x) => (x.loading ? 0 : x.resumed)), preview = useUi((x) => x.preview), hud = useUi((x) => x.hud), boost = useUi((x) => x.boost)
  useEffect(() => { if (!resumed) return; const t = setTimeout(() => ui({ resumed: 0 }), 8000); return () => clearTimeout(t) }, [resumed])
  return <>
    {!!resumed && <div className={cx('vglass', s.resume)}><Pane flat={flat} /><span>已从 <b className="num">{fmt(resumed)}</b> 继续</span><button type="button" onClick={() => { seek(0); ui({ resumed: 0 }) }}>从头看</button><button type="button" aria-label="关闭提示" onClick={() => ui({ resumed: 0 })}><X size={16} /></button></div>}
    {preview && <div className={s.trial}>{preview}</div>}
    {(boost || hud) && <div className={cx('vglass', s.hud)}><Pane flat={flat} />{boost ? '3 倍速播放中' : hud!.text}</div>}
  </>
}
function DmBar() {
  const n = useUi((x) => x.dmCount), cut = useUi((x) => x.dmBlocked)
  return <div className={s.dmbar} data-area><span className={s.info}>{n > 0 && <span><b className="num">{n}</b> 条弹幕{cut > 0 && <>，屏蔽了 <b className="num">{cut}</b> 条</>}</span>}</span><DmSwitch /><Pop id="dm" label="弹幕设置" trigger={<SlidersHorizontal size={20} />}><DanmakuPanel /></Pop><DmInput id="bar" /></div>
}

function Stage() {
  const layout = usePlayer((x) => x.layout), title = usePlayer((x) => x.target?.title), has = usePlayer((x) => !!x.target), playing = usePlayer((x) => x.playing)
  const big = layout === 'full', pop = usePop((x) => !!x.id), blank = useUi((x) => x.loading || x.stale || !!x.error), fit = useUi((x) => x.fit), hdr = useUi(isHdr)
  const pic = useRef<HTMLDivElement>(null), dm = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false), idle = useRef(0), click = useRef(0), right = useRef({ t: 0, long: false }), held = useRef(false)
  const wake = (ms = 3000) => { setNear(true); clearTimeout(idle.current); idle.current = window.setTimeout(() => { if (root.current?.querySelector('form input:focus')) return wake(); setNear(false) }, ms) }
  // 弹幕引擎初始化时要量尺寸、读字体，host 得先进文档
  useLayoutEffect(() => { if (!host.isConnected) document.body.append(host); pic.current!.prepend(video, freezeFrame); return mountDanmaku(dm.current!) }, [])
  useEffect(() => { onKeyActivity(() => wake(1500)); return bindKeys() }, [])
  const shown = has && (near || pop || (!playing && !blank))
  const menu = (e: { clientX: number; clientY: number }) => {
    const it = dmAt(e.clientX, e.clientY), t = usePlayer.getState().target
    if (!t) return
    if (it) return openMenu({ x: e.clientX, y: e.clientY }, [{ label: <span className="clamp1" style={{ maxWidth: 260, color: 'var(--text-3)' }}>{it.text}</span>, disabled: true }, { label: '点赞', icon: <Heart size={16} />, onClick: () => likeDanmaku(it.id) }, { label: '复制', icon: <Copy size={16} />, onClick: () => window.bili.clipboard.writeText(it.text).then(() => toast('已复制')) }, { sep: true, label: '' }, { label: '屏蔽这句话', icon: <MessageSquareOff size={16} />, onClick: () => void blockDanmaku(0, it) }, { label: '屏蔽发送者', icon: <UserX size={16} />, onClick: () => void blockDanmaku(2, it) }])
    const url = t.kind === 'pgc' ? `https://www.bilibili.com/bangumi/play/ep${t.epId}` : `https://www.bilibili.com/video/${t.bvid}?t=${Math.floor(video.currentTime)}`, loop = useUi.getState().loop
    openMenu({ x: e.clientX, y: e.clientY }, [{ label: '截图', icon: <Camera size={16} />, onClick: () => void capture() }, { label: document.pictureInPictureElement ? '退出画中画' : '画中画', icon: <PictureInPicture2 size={16} />, onClick: () => void pip() }, { sep: true, label: '' }, { label: '循环播放', icon: <Repeat size={16} />, on: loop, onClick: () => setLoop(!loop) }, { label: t.kind === 'pgc' ? '复制链接' : '复制当前时间的链接', icon: <Link2 size={16} />, onClick: () => window.bili.clipboard.writeText(url).then(() => toast('链接已复制')) }])
  }
  const endRight = () => { clearTimeout(right.current.t); if (right.current.long) { right.current.long = false; setBoost(false); return true } return false }
  return <>
    <div ref={root} className={s.stage} data-theme="dark" data-area data-big={big || undefined} data-hdr={hdr || undefined} data-shown={shown || undefined} data-idle={(!shown && playing) || undefined}
      onPointerMove={() => { wake() }} onPointerLeave={() => { if (!right.current.long) wake(400) }}>
      <div ref={pic} className={s.pic} data-fit={fit}
        onClick={() => { if (blank) return; clearTimeout(click.current); if (pop) return closePop(); click.current = window.setTimeout(toggle, 210) }}
        onDoubleClick={() => { clearTimeout(click.current); toggleLayout('full') }}
        onWheel={(e) => { if (e.deltaY && !blank) setVolume(useUi.getState().volume - Math.sign(e.deltaY) * 0.05, true) }}
        onPointerDown={(e) => { if (e.button !== 2) return; e.currentTarget.setPointerCapture(e.pointerId); right.current.t = window.setTimeout(() => { right.current.long = true; setBoost(true) }, 350) }}
        onPointerUp={(e) => { if (e.button !== 2) return; held.current = endRight() }} onPointerCancel={endRight} onContextMenu={(e) => { e.preventDefault(); if (!held.current && !blank) menu(e); held.current = false }}>
        <div ref={dm} className={s.dm} />
      </div>
      <Cover /><Subtitles />
      <Center />
      <Notices /><Skip />
      {big && <div className={s.head}><span className="clamp1">{title}</span></div>}
      {has && !blank && <Controls shown={shown} big={big} />}
    </div>
    {!big && <DmBar />}
  </>
}
function Host() {
  const park = useRef<HTMLDivElement>(null), full = useRef<HTMLDivElement>(null), big = usePlayer((x) => x.layout === 'full')
  useLayoutEffect(() => { host.className = s.host; setHomes(park.current!, full.current!); boot() }, [])
  return <><div ref={park} className={s.park} /><div ref={full} className={s.full} data-on={big || undefined} />{createPortal(<Stage />, host)}</>
}
/** 主窗口里不放视频，只有播放窗口需要 */
export default function PlayerHost() { return IS_PLAYER ? <Host /> : null }
