/** 播放器界面自己的状态。时间等高频数据不放这里（见 player-bus 的 time 和 Progress 的 rAF） */
import { create } from 'zustand'
import type { AudioPref } from './mpd'
export interface Quality { qn: number; label: string; tag?: string; /** 不能看的原因 */ locked?: string }
export interface Chapter { from: number; to: number; title: string }
export interface Subtitle { id: string; lan: string; name: string; url: string }
export interface Shot { images: string[]; index: number[]; cols: number; rows: number; w: number; h: number }
export interface PlayError { title: string; text: string; /** 重试有没有意义 */ retry: boolean; login?: boolean }
export type Fit = 'contain' | 'cover' | 'fill'
export interface PlayerUi {
  /** 正在加载新视频（还没有画面） */
  loading: boolean
  /** 播放中卡住等数据 */
  waiting: boolean
  /** 正在换到另一条线路 */
  switching: boolean
  /** 断网了，正在自己重连 */
  offline: boolean
  ended: boolean
  error: PlayError | null
  /** 页面已切到别的视频，等它给出新目标 */
  stale: boolean
  qualities: Quality[]
  /** 选中的清晰度，0 = 自动 */ qn: number
  /** 实际在播的清晰度 */ playingQn: number
  hires: boolean; dolby: boolean
  audio: AudioPref
  chapters: Chapter[]; skips: { from: number; to: number; text: string }[]
  subtitles: Subtitle[]; subtitleId: string
  shot: Shot | null
  /** 从多少秒续播的，非 0 时显示提示 */ resumed: number
  preview: string
  dmCount: number; /** 被屏蔽词挡掉的条数 */ dmBlocked: number
  loop: boolean
  /** 画面怎么放进窗口：完整 / 裁切铺满 / 拉伸 */ fit: Fit
  /** 临时 3 倍速 */ boost: boolean
  volume: number; muted: boolean; rate: number
  hud: { text: string; n: number } | null
  /** 画面宽高比 */ ratio: number
  pip: boolean
}
export const FRESH = { loading: false, waiting: false, switching: false, offline: false, ended: false, error: null, qualities: [], playingQn: 0, hires: false, dolby: false, chapters: [], skips: [], subtitles: [], subtitleId: '', shot: null, resumed: 0, preview: '', dmCount: 0, dmBlocked: 0, stale: false }
export const useUi = create<PlayerUi>(() => ({ ...FRESH, qn: 0, audio: 'auto', loop: false, fit: 'contain', boost: false, volume: 0.8, muted: false, rate: 1, hud: null, ratio: 16 / 9, pip: false }))
export const ui = useUi.setState
let hudT = 0
/** 画面中央的短提示 */
export const hud = (text: string) => { clearTimeout(hudT); ui({ hud: { text, n: Date.now() } }); hudT = window.setTimeout(() => ui({ hud: null }), 900) }
/** 正在放 HDR、杜比视界：视频上的玻璃退回平的（画进画布颜色会变） */
export const isHdr = (x: PlayerUi) => [125, 126, 129].includes(x.playingQn)
