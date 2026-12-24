/** 把弹幕引擎接到播放器上：按进度取分段、应用屏蔽规则、发送。 */
import { create } from 'zustand'
import { A, api } from '@/lib/api'
import { getMe } from '@/lib/me'
import { queryClient } from '@/lib/query'
import { usePlayer } from '@/lib/player-bus'
import { getSettings } from '@/lib/settings'
import { createDanmaku, type DanmakuEngine, type DanmakuItem } from '@/features/danmaku/engine'
import { toast, toastError } from '@/ui'
import { video } from './core'
import { fetchSegment, matcher, SEG, toItem, type DmElem, type DmRule } from './dm'
import { ui, useUi } from './state'

let engine: DanmakuEngine | null = null, layer: HTMLElement | null = null
let cid = 0, segs = new Map<number, 'busy' | 'done' | number>(), hashes = new Map<string, string>(), all: DmElem[] = [], mine: DanmakuItem[] = []
let blocked: ReturnType<typeof matcher> = () => false, rules: DmRule[] = []
/** 账号里的屏蔽词条数，-1 = 还没读到 */
export const useRules = create<{ n: number }>(() => ({ n: -1 }))
/** 和设置页的弹幕屏蔽共用同一份缓存 */
const FILTER = ['dm-filter']
function apply(r: DmRule[]) {
  useRules.setState({ n: r.length })
  if (r === rules || (!r.length && !rules.length)) return
  rules = r; blocked = matcher(r); refeed()
}
/** 设置页在另一个窗口里改屏蔽词，所以换视频和切回窗口时要重新核对；读不到就沿用手上的 */
async function loadRules(fresh = 5 * 60e3) {
  try { if ((await getMe()).isLogin) apply(await queryClient.fetchQuery({ queryKey: FILTER, staleTime: fresh, queryFn: () => api.get<{ rule: DmRule[] | null }>(A + '/x/dm/filter/user').then((d) => d?.rule ?? []) })) } catch { /* 下次再读 */ }
}
function refeed() { if (!engine || !cid) return; engine.clear(); ui({ dmBlocked: 0 }); feed(all); engine.add(mine) }
function feed(l: DmElem[]) {
  const ok = l.filter((e) => !blocked(e))
  if (ok.length < l.length) ui({ dmBlocked: useUi.getState().dmBlocked + l.length - ok.length })
  for (const e of ok) hashes.set(e.idStr, e.midHash)
  engine?.add(ok.map(toItem))
}
async function need(n: number) {
  const t = usePlayer.getState().target, st = segs.get(n), max = Math.max(1, Math.ceil((usePlayer.getState().duration || 1) / SEG))
  if (!t || n < 1 || n > max || st === 'busy' || st === 'done' || (typeof st === 'number' && Date.now() < st)) return
  const c = t.cid; segs.set(n, 'busy')
  try { const [l] = await Promise.all([fetchSegment(c, t.aid, n), Promise.race([loadRules(), new Promise((r) => setTimeout(r, 1500))])]); if (c !== cid) return; segs.set(n, 'done'); all.push(...l); feed(l); ui({ dmCount: all.length }) }
  catch { if (c === cid) segs.set(n, Date.now() + 15000) }
}
function pump() {
  if (!getSettings().danmaku.on || !cid || useUi.getState().loading) return
  const t = video.currentTime, n = Math.floor(t / SEG) + 1
  void need(n); if (t % SEG > SEG - 40) void need(n + 1)
}
function sync() {
  const s = getSettings().danmaku
  engine?.setOptions({ ...s, inset: useUi.getState().subtitleId ? 0.14 : 0 }); engine?.setVisible(s.on); pump()
}
export function mountDanmaku(el: HTMLElement) {
  layer = el
  engine = createDanmaku(el, getSettings().danmaku)
  engine.setClock(() => ({ time: video.currentTime, playing: !video.paused && video.readyState > 2 && video.playbackRate > 0, rate: video.playbackRate }), true)
  const wake = () => engine?.wake(), evs = ['play', 'playing', 'pause', 'waiting', 'seeking', 'seeked', 'ratechange', 'emptied', 'timeupdate']
  evs.forEach((e) => video.addEventListener(e, wake))
  const reset = () => { const c = usePlayer.getState().target?.cid ?? 0; if (c === cid) return; cid = c; segs = new Map(); hashes = new Map(); all = []; mine = []; engine!.clear() }
  reset(); if (all.length) feed(all); sync()
  const offs = [usePlayer.subscribe((a, b) => { if (a.target !== b.target) reset(); if (a.time !== b.time || a.target !== b.target) pump() }), useUi.subscribe((a, b) => { if (a.loading !== b.loading) pump(); if (a.subtitleId !== b.subtitleId) sync() }), window.bili.on('settings', sync)]
  const back = () => { if (cid) void loadRules(30e3) }
  addEventListener('focus', back); offs.push(() => removeEventListener('focus', back))
  return () => { offs.forEach((f) => f()); evs.forEach((e) => video.removeEventListener(e, wake)); engine?.destroy(); engine = null; layer = null }
}
/** 屏幕坐标处的弹幕 */
export function dmAt(x: number, y: number): DanmakuItem | null {
  if (!layer || !engine || !getSettings().danmaku.on) return null
  const r = layer.getBoundingClientRect(), k = layer.offsetWidth / (r.width || 1)
  return engine.hit((x - r.left) * k, (y - r.top) * k)
}
export async function sendDanmaku(text: string, color: number, mode: number): Promise<boolean> {
  const t = usePlayer.getState().target
  if (!t || !text.trim()) return false
  try {
    const d = await api.post<{ dmid_str?: string; visible?: boolean } | null>(A + '/x/v2/dm/post', { type: 1, oid: t.cid, aid: t.aid, bvid: t.bvid, msg: text.trim(), progress: Math.round(video.currentTime * 1000), color, fontsize: 25, mode, pool: 0, rnd: Date.now() * 1000, plat: 1, checkbox_type: 0, colorful: 0, gaiasource: 'main_web' }, { wbi: true })
    const it: DanmakuItem = { id: d?.dmid_str ?? 'mine' + Date.now(), time: video.currentTime, text: text.trim(), mode, size: 25, color, mine: true }
    mine.push(it); engine?.push(it)
    return true
  } catch (e) { toastError(e); return false }
}
export const likeDanmaku = (id: string) => api.post(A + '/x/v2/dm/thumbup/add', { oid: cid, dmid: id, op: 1, platform: 'web_player' }).then(() => toast('已点赞'), toastError)
/** 屏蔽：0 关键词 2 发送者。立刻从画面上拿掉，失败再放回来 */
export async function blockDanmaku(type: 0 | 2, it: DanmakuItem) {
  const filter = type === 0 ? it.text : hashes.get(it.id)
  if (!filter) return toast('找不到这条弹幕的发送者', { bad: true })
  const tmp: DmRule = { id: -Date.now(), type, filter }, put = (f: (l: DmRule[]) => DmRule[]) => { const l = f(rules); queryClient.setQueryData(FILTER, l); apply(l) }
  put((l) => [tmp, ...l])
  try { const d = await api.post<{ id?: number } | null>(A + '/x/dm/filter/user/add', { type, filter }); put((l) => l.map((x) => (x.id === tmp.id ? { ...x, id: d?.id ?? x.id } : x))); toast(type === 0 ? '已屏蔽这句话' : '已屏蔽这个人的弹幕') } catch (e) { put((l) => l.filter((x) => x.id !== tmp.id)); toastError(e) }
}
