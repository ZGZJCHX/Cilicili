/** 每个分P看到哪了。播放时在本机记录，再用最近的观看历史补上其他设备看过的 */
import { create } from 'zustand'
import { A, api } from '@/lib/api'
import { usePlayer } from '@/lib/player-bus'
type Mark = [sec: number, at: number] // sec=-1 看完
export const useProgress = create<Record<number, Mark>>(() => ({}))
let ready: Promise<void> | undefined, seeded = 0, dirty = false
export function loadProgress() {
  ready ??= window.bili.store.get<Record<number, Mark>>('video-progress').then((d) => { if (d) useProgress.setState((s) => ({ ...d, ...s })) }, () => {})
  if (Date.now() - seeded < 5 * 60e3) return
  seeded = Date.now()
  void ready.then(() => api.get(A + '/x/web-interface/history/cursor', { ps: 30, type: 'archive' })).then((d) => {
    const cur = useProgress.getState(), add: Record<number, Mark> = {}
    for (const h of d?.list ?? []) { const cid = h.history?.cid; if (cid && h.progress && h.view_at > (cur[cid]?.[1] ?? 0)) add[cid] = [h.progress, h.view_at] }
    useProgress.setState(add)
  }).catch(() => {})
}
function save() {
  if (!dirty) return
  dirty = false
  const keep = Object.entries(useProgress.getState()).sort((a, b) => b[1][1] - a[1][1]).slice(0, 3000)
  void window.bili.store.set('video-progress', Object.fromEntries(keep))
}
usePlayer.subscribe((s, prev) => {
  if (s.target?.cid !== prev.target?.cid) return save()
  if (!s.target || s.time < 5 || !s.duration || Math.floor(s.time / 5) === Math.floor(prev.time / 5)) return
  dirty = true
  useProgress.setState({ [s.target.cid]: [s.duration - s.time < 6 ? -1 : Math.floor(s.time), Math.floor(Date.now() / 1000)] })
  if (Math.floor(s.time / 30) !== Math.floor(prev.time / 30)) save()
})
