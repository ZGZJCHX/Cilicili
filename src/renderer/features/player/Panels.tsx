import type { ReactNode } from 'react'
import { Camera, Check, ChevronRight, PictureInPicture2 } from 'lucide-react'
import type { Settings } from '@shared/ipc'
import { setSettings, useSettings } from '@/lib/settings'
import { usePlayer } from '@/lib/player-bus'
import { duration as fmt } from '@/lib/format'
import { Button, cx, Segmented, Switch } from '@/ui'
import { nav } from '@/lib/nav'
import { capture, pip, RATES, seek, setAudio, setFit, setLoop, setQuality, setRate } from './core'
import { useRules } from './dmlayer'
import { closePop, Range } from './Pop'
import { ui, useUi } from './state'
import s from './player.module.css'
const Item = ({ on, onClick, children, disabled }: { on?: boolean; onClick(): void; children: ReactNode; disabled?: boolean }) => <button type="button" className={s.opt} data-on={on || undefined} disabled={disabled} onClick={() => { closePop(); onClick() }}>{children}{on && <Check size={16} />}</button>
export function RateMenu() { const r = useUi((x) => x.rate); return <div className={s.list} style={{ minWidth: 84 }}>{RATES.map((v) => <Item key={v} on={v === r} onClick={() => setRate(v)}><span className="num">{v} 倍</span></Item>)}</div> }
export function QualityMenu() {
  const { qualities, qn, playingQn } = useUi(), now = qualities.find((q) => q.qn === playingQn), sel = !qn || qualities.some((q) => q.qn === qn && !q.locked) ? qn : playingQn
  return <div className={s.list} style={{ minWidth: 168 }}>{qualities.map((q) => <Item key={q.qn} on={q.qn === sel} disabled={!!q.locked} onClick={() => setQuality(q.qn)}><span>{q.label}</span>{q.locked && <small>{q.locked}</small>}</Item>)}<Item on={!qn} onClick={() => setQuality(0)}><span>自动</span>{!qn && now && <small>{now.label}</small>}</Item></div>
}
export function ChapterMenu() { const ch = useUi((x) => x.chapters), i = usePlayer((x) => ch.findIndex((c) => x.time >= c.from && x.time < c.to)); return <div className={s.list} style={{ width: 280 }}>{ch.map((c, n) => <Item key={c.from} on={n === i} onClick={() => seek(c.from)}><span className="clamp1">{c.title}</span><small className="num">{fmt(c.from)}</small></Item>)}</div> }
export function SubtitleMenu() {
  const subs = useUi((x) => x.subtitles), id = useUi((x) => x.subtitleId), st = useSettings((x) => x.subtitle)
  const pick = (v: string) => { ui({ subtitleId: v }); void setSettings({ subtitle: { on: !!v } }) }
  return <div className={s.form} style={{ width: 280 }}><div className={cx(s.list, s.flush)}>{subs.map((x) => <Item key={x.id} on={x.id === id} onClick={() => pick(x.id)}>{x.name}</Item>)}<Item on={!id} onClick={() => pick('')}>不显示字幕</Item></div>
    <Range name="字号" value={st.scale} min={0.6} max={2} step={0.1} show={(v) => Math.round(v * 100) + '%'} onChange={(scale) => setSettings({ subtitle: { scale } })} /><Range name="底色" value={st.background} min={0} max={1} step={0.05} show={(v) => Math.round(v * 100) + '%'} onChange={(background) => setSettings({ subtitle: { background } })} /></div>
}
const pct = (v: number) => Math.round(v * 100) + '%'
export function DanmakuPanel() {
  const d = useSettings((x) => x.danmaku), rules = useRules((x) => x.n), set = (danmaku: Partial<Settings['danmaku']>) => void setSettings({ danmaku })
  const kind = (k: 'scroll' | 'top' | 'bottom' | 'colorful', name: string) => <button type="button" aria-pressed={d[k]} className={s.chip} onClick={() => set({ [k]: !d[k] })}>{name}</button>
  return <div className={s.form} style={{ width: 324 }}>
    <div className={s.line}><span>显示类型</span><div className={s.chips}>{kind('scroll', '滚动')}{kind('top', '顶部')}{kind('bottom', '底部')}{kind('colorful', '彩色')}</div></div>
    <Range name="显示区域" value={d.area} min={0.25} max={1} step={0.25} show={(v) => (v === 1 ? '全屏' : v === 0.5 ? '半屏' : pct(v))} onChange={(area) => set({ area })} />
    <Range name="不透明度" value={d.opacity} min={0.1} max={1} step={0.05} show={pct} onChange={(opacity) => set({ opacity })} />
    <Range name="字号" value={d.scale} min={0.5} max={1.8} step={0.05} show={pct} onChange={(scale) => set({ scale })} />
    <Range name="滚动速度" value={d.speed} min={0.5} max={2} step={0.1} show={(v) => v.toFixed(1) + ' 倍'} onChange={(speed) => set({ speed })} />
    <Range name="智能屏蔽" value={d.weight} min={0} max={11} step={1} show={(v) => (v ? v + ' 级' : '关')} onChange={(weight) => set({ weight })} />
    <div className={s.line}><span>密度</span><Segmented value={d.density} onChange={(density) => set({ density })} options={[{ value: 'less', label: '少' }, { value: 'normal', label: '适中' }, { value: 'all', label: '全部' }]} /></div>
    <div className={s.line}><span>粗体</span><i /><Switch label="粗体" on={d.bold} onChange={(bold) => set({ bold })} /></div>
    <button type="button" className={s.link} onClick={() => { closePop(); nav.go('settings', { section: 'danmaku' }) }}><span>屏蔽词</span>{rules >= 0 && <small className="num">{rules ? rules + ' 条' : '没有'}</small>}<ChevronRight size={16} /></button>
  </div>
}
const Row = ({ name, on, set }: { name: string; on: boolean; set(v: boolean): void }) => <div className={s.line}><span>{name}</span><i /><Switch label={name} on={on} onChange={set} /></div>
export function SettingsPanel() {
  const st = useSettings((x) => x), loop = useUi((x) => x.loop), audio = useUi((x) => x.audio), hires = useUi((x) => x.hires), dolby = useUi((x) => x.dolby), fit = useUi((x) => x.fit), inPip = useUi((x) => x.pip)
  return <div className={s.form} style={{ width: 300 }}>
    <div className={s.acts}><Button small icon={<Camera size={16} />} onClick={() => { closePop(); void capture() }}>截图</Button><Button small icon={<PictureInPicture2 size={16} />} onClick={() => { closePop(); void pip() }}>{inPip ? '退出画中画' : '画中画'}</Button></div>
    <div className={s.stack}><span>画面</span><Segmented value={fit} onChange={setFit} options={[{ value: 'contain', label: '完整' }, { value: 'cover', label: '裁切铺满' }, { value: 'fill', label: '拉伸' }]} /></div>
    <Row name="循环播放" on={loop} set={setLoop} />
    <Row name="自动连播" on={st.autoNext} set={(autoNext) => setSettings({ autoNext })} />
    <Row name="响度均衡" on={st.loudnessNormalize} set={(loudnessNormalize) => setSettings({ loudnessNormalize })} />
    <Row name="加速下载" on={st.cdnRace} set={(cdnRace) => setSettings({ cdnRace })} />
    <div className={s.stack}><span>视频编码</span><Segmented value={st.codec} onChange={(codec) => setSettings({ codec })} options={[{ value: 'auto', label: '自动' }, { value: 'hevc', label: 'HEVC' }, { value: 'avc', label: 'AVC' }, { value: 'av1', label: 'AV1' }]} /></div>
    {(hires || dolby) && <div className={s.stack}><span>音质</span><Segmented value={audio} onChange={setAudio} options={[{ value: 'auto', label: '自动' }, ...(hires ? [{ value: 'hires' as const, label: 'Hi-Res' }] : []), ...(dolby ? [{ value: 'dolby' as const, label: '杜比' }] : []), { value: 'normal', label: '标准' }]} /></div>}
  </div>
}
