import { useRef } from 'react'
import { ChevronDown, Maximize, Minimize, Pause, Play, Settings, SkipBack, SkipForward, Volume1, Volume2, VolumeX, Captions, SlidersHorizontal } from 'lucide-react'
import { usePlayer } from '@/lib/player-bus'
import { useSettings } from '@/lib/settings'
import { duration as fmt } from '@/lib/format'
import { cx, IconButton } from '@/ui'
import { go, setMuted, setVolume, toggle } from './core'
import { DmInput } from './DmInput'
import { toggleDanmaku } from './keys'
import { ChapterMenu, DanmakuPanel, QualityMenu, RateMenu, SettingsPanel, SubtitleMenu } from './Panels'
import { toggleLayout } from './place'
import { Pane } from '@/ui/videoGlass'
import { isHdr } from './state'
import { Pop } from './Pop'
import { Progress } from './Progress'
import { useUi } from './state'
import { WideIcon } from './WideIcon'
import s from './player.module.css'

function Time() { const t = usePlayer((x) => Math.floor(x.time)), d = usePlayer((x) => x.duration); return <span className={cx(s.time, 'num')}>{fmt(t)}<i>/</i>{fmt(d)}</span> }
function ChapterNow() { const ch = useUi((x) => x.chapters), name = usePlayer((x) => ch.find((c) => x.time >= c.from && x.time < c.to)?.title ?? ''); return ch.length ? <Pop id="chapter" label="章节" className={cx(s.txt, s.chapter)} trigger={<><span className="clamp1">{name || '章节'}</span><ChevronDown size={14} /></>}><ChapterMenu /></Pop> : null }
function Volume() {
  const v = useUi((x) => x.volume), m = useUi((x) => x.muted), n = m ? 0 : v, bar = useRef<HTMLDivElement>(null)
  const set = (e: React.PointerEvent) => { const r = bar.current!.getBoundingClientRect(); setVolume((r.bottom - e.clientY) / r.height) }
  return <Pop id="volume" label="音量" trigger={<span onClick={(e) => { e.stopPropagation(); setMuted(!m) }} className={s.fill}>{n === 0 ? <VolumeX size={20} /> : n < 0.5 ? <Volume1 size={20} /> : <Volume2 size={20} />}</span>}>
    <div className={s.vol} onWheel={(e) => setVolume(v - Math.sign(e.deltaY) * 0.05)}><b className="num">{Math.round(n * 100)}</b><div ref={bar} role="slider" aria-label="音量" aria-valuenow={Math.round(n * 100)} aria-valuemin={0} aria-valuemax={100} onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); set(e) }} onPointerMove={(e) => { if (e.buttons & 1) set(e) }}><i style={{ height: n * 100 + '%' }} /></div></div>
  </Pop>
}
export function DmSwitch({ className }: { className?: string }) { const on = useSettings((x) => x.danmaku.on); return <IconButton className={cx(s.dmsw, className)} label={on ? '关闭弹幕 (D)' : '打开弹幕 (D)'} aria-pressed={on} onClick={toggleDanmaku}><span>弹</span></IconButton> }
/** 一颗玻璃胶囊，里面放一组按钮 */
function Pill({ on, className, children }: { on: boolean; className?: string; children: React.ReactNode }) { const flat = useUi(isHdr); return <div className={cx('vglass', s.pill, className)}><Pane on={on} flat={flat} />{children}</div> }
export function Controls({ shown, big }: { shown: boolean; big: boolean }) {
  const playing = usePlayer((x) => x.playing), layout = usePlayer((x) => x.layout), next = usePlayer((x) => !!x.target?.next), prev = usePlayer((x) => !!x.target?.prev)
  const qs = useUi((x) => x.qualities), qn = useUi((x) => x.qn), pq = useUi((x) => x.playingQn), rate = useUi((x) => x.rate), subs = useUi((x) => x.subtitles.length > 0), sub = useUi((x) => !!x.subtitleId)
  const flat = useUi(isHdr)
  const now = qs.find((q) => q.qn === qn && !q.locked) ?? qs.find((q) => q.qn === pq)
  return <div className={s.controls}>
    <Progress shown={shown} />
    <div className={s.row}>
      <Pill on={shown} className={s.play}><IconButton className={cx(s.cb, s.main)} label={playing ? '暂停 (空格)' : '播放 (空格)'} onClick={toggle}>{playing ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" />}</IconButton></Pill>
      {(prev || next) && <Pill on={shown}>{prev && <IconButton className={cx(s.cb, s.opt2)} label="上一个" onClick={() => void go('prev')}><SkipBack size={20} fill="currentColor" /></IconButton>}
        {next && <IconButton className={s.cb} label="下一个 (N)" onClick={() => void go('next')}><SkipForward size={20} fill="currentColor" /></IconButton>}</Pill>}
      <Pill on={shown} className={s.when}><Time /><ChapterNow /></Pill>
      <div className={s.mid}>{big && <div className={cx('vglass', s.pill, s.dmrow)}><Pane on={shown} flat={flat} /><DmSwitch /><Pop id="dm" label="弹幕设置" trigger={<SlidersHorizontal size={20} />}><DanmakuPanel /></Pop><DmInput id="big" /></div>}</div>
      <Pill on={shown}>{qs.length > 0 && <Pop id="quality" label="清晰度" className={s.txt} trigger={now?.label ?? '自动'}><QualityMenu /></Pop>}
      <Pop id="rate" label="倍速" className={cx(s.txt, 'num')} trigger={rate === 1 ? '倍速' : rate + ' 倍'}><RateMenu /></Pop>
      {subs && <Pop id="subtitle" label="字幕" className={sub ? s.lit : undefined} trigger={<Captions size={20} />}><SubtitleMenu /></Pop>}
      <Volume />
      <Pop id="settings" label="播放设置" trigger={<Settings size={20} />}><SettingsPanel /></Pop>
      {layout !== 'full' && <IconButton className={cx(s.cb, s.opt2)} label={layout === 'wide' ? '退出宽屏 (W)' : '宽屏 (W)'} onClick={() => toggleLayout('wide')}><WideIcon on={layout === 'wide'} /></IconButton>}
      <IconButton className={s.cb} label={layout === 'full' ? '退出全屏 (F)' : '全屏 (F)'} onClick={() => toggleLayout('full')}>{layout === 'full' ? <Minimize size={20} /> : <Maximize size={20} />}</IconButton></Pill>
    </div>
  </div>
}
