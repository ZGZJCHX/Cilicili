/** playurl 的 dash → 给 shaka 用的 MPD，以及编码、清晰度的选择。纯函数。 */
import type { Settings } from '@shared/ipc'
export interface DashStream { id: number; baseUrl?: string; base_url?: string; backupUrl?: string[] | null; backup_url?: string[] | null; bandwidth: number; mimeType?: string; mime_type?: string; codecs: string; width?: number; height?: number; frameRate?: string; frame_rate?: string; codecid?: number; SegmentBase?: { Initialization: string; indexRange: string }; segment_base?: { initialization: string; index_range: string } }
export interface Dash { duration: number; video: DashStream[]; audio: DashStream[] | null; dolby?: { audio?: DashStream[] | null } | null; flac?: { audio?: DashStream | null } | null }
export type Family = 'hevc' | 'avc' | 'av1'
export const familyOf = (s: DashStream): Family => (s.codecid === 12 || /^(hev|hvc)/.test(s.codecs) ? 'hevc' : s.codecid === 13 || /^av01/.test(s.codecs) ? 'av1' : 'avc')
/** 8K、HDR、杜比视界不和普通档混在一条阶梯里。自动档只在 HDR 屏幕上、网速够时选 HDR（pickHdr） */
export const SPECIAL = new Set([125, 126, 127, 129])
export const urlsOf = (s: DashStream) => [...new Set([s.baseUrl ?? s.base_url!, ...(s.backupUrl ?? s.backup_url ?? [])])].map((u) => u.replace(/^http:/, 'https:'))
export const fileOf = (u: string) => new URL(u).pathname.split('/').pop()!
const mime = (s: DashStream) => s.mimeType ?? s.mime_type ?? 'video/mp4'
const range = (s: DashStream) => ({ init: s.SegmentBase?.Initialization ?? s.segment_base!.initialization, index: s.SegmentBase?.indexRange ?? s.segment_base!.index_range })

export type AudioPref = 'auto' | 'hires' | 'dolby' | 'normal'
export function pickAudio(d: Dash, pref: AudioPref, can: (type: string) => boolean): DashStream | null {
  const ok = (s?: DashStream | null) => !!s && can(`${mime(s)}; codecs="${s.codecs}"`)
  const flac = d.flac?.audio, dolby = d.dolby?.audio?.[0], plain = [...(d.audio ?? [])].filter(ok).sort((a, b) => b.id - a.id || b.bandwidth - a.bandwidth)[0] ?? d.audio?.[0] ?? null
  if (pref === 'dolby' && ok(dolby)) return dolby!
  if ((pref === 'hires' || pref === 'auto') && ok(flac)) return flac!
  return plain ?? (ok(flac) ? flac! : null)
}
/** 按偏好给出编码尝试顺序。auto：硬解顺畅的 HEVC、AVC 在前，AV1 垫底（起播慢） */
export function codecOrder(pref: Settings['codec'], smooth: Record<Family, boolean>): Family[] {
  const base: Family[] = pref === 'auto' ? ['hevc', 'avc', 'av1'] : [pref, ...(['hevc', 'avc', 'av1'] as Family[]).filter((f) => f !== pref)]
  return pref === 'auto' ? [...base.filter((f) => smooth[f]), ...base.filter((f) => !smooth[f])] : base
}
/**
 * 决定这次加载哪些视频流。普通档位用同一种编码组成一条完整阶梯（档间切换无缝）；
 * qn 是特殊档位，或首选编码里没有这一档时，换成包含它的那组。
 */
export function pickVideos(d: Dash, order: Family[], qn: number, can: (type: string) => boolean): DashStream[] {
  const ok = d.video.filter((s) => can(`${mime(s)}; codecs="${s.codecs}"`)), pool = ok.length ? ok : d.video
  if (SPECIAL.has(qn)) { const s = order.map((f) => pool.find((v) => v.id === qn && familyOf(v) === f)).find(Boolean); if (s) return [s] }
  const normal = pool.filter((s) => !SPECIAL.has(s.id)), base = normal.length ? normal : pool
  const ladder = (f: Family) => { const m = new Map<number, DashStream>(); for (const s of base) if (familyOf(s) === f && !m.has(s.id)) m.set(s.id, s); return [...m.values()].sort((a, b) => b.id - a.id) }
  const all = order.map(ladder).filter((l) => l.length)
  if (qn) { const hit = all.find((l) => l.some((s) => s.id === qn)); if (hit) return hit }
  // 首选编码的最高档比别人低一截时（少见），用能到最高档的那种
  const top = Math.max(...base.map((s) => s.id))
  return all.find((l) => l[0].id === top) ?? all[0] ?? []
}
/** 省电档：去掉比屏幕还大的画面，只留到刚好铺满屏幕的那一档（同尺寸的高帧率、高码率都保留） */
export function fitScreen(l: DashStream[], w: number, h: number): DashStream[] {
  const size = (s: DashStream) => (s.width ?? 0) * (s.height ?? 0)
  const enough = l.filter((s) => s.width && s.height && Math.min(w / s.width, h / s.height) <= 1.1).map(size)
  return enough.length ? l.filter((s) => size(s) <= Math.min(...enough) * 1.02) : l
}
/** 自动档要不要直接上 HDR：屏幕开着 HDR、能硬解、网速有余量。B 站的杜比视界底层是 HLG，不用杜比解码器也能按 HDR 正常显示 */
export function pickHdr(d: Dash, can: (type: string) => boolean, bitsPerSec: number): number {
  const s = [125, 126].flatMap((id) => d.video.filter((v) => v.id === id && can(`${mime(v)}; codecs="${v.codecs}"`)))[0]
  return s && bitsPerSec > s.bandwidth * 1.5 ? s.id : 0
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
export function buildMpd(duration: number, videos: DashStream[], audio: DashStream | null): string {
  const rep = (s: DashStream, kind: 'v' | 'a') => {
    const r = range(s), fps = s.frameRate ?? s.frame_rate
    return `<Representation id="${kind}${s.id}" bandwidth="${s.bandwidth}" codecs="${esc(s.codecs)}" mimeType="${mime(s)}"${kind === 'v' ? ` width="${s.width}" height="${s.height}"${fps ? ` frameRate="${esc(fps)}"` : ''}` : ''}><BaseURL>${esc(urlsOf(s)[0])}</BaseURL><SegmentBase indexRange="${r.index}"><Initialization range="${r.init}"/></SegmentBase></Representation>`
  }
  const set = (kind: 'v' | 'a', l: DashStream[]) => (l.length ? `<AdaptationSet contentType="${kind === 'v' ? 'video' : 'audio'}" subsegmentAlignment="true" subsegmentStartsWithSAP="1">${l.map((s) => rep(s, kind)).join('')}</AdaptationSet>` : '')
  return `<?xml version="1.0" encoding="UTF-8"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" minBufferTime="PT1.5S" mediaPresentationDuration="PT${duration}S"><Period>${set('v', videos)}${set('a', audio ? [audio] : [])}</Period></MPD>`
}
