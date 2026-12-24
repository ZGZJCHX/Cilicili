/** 固定在侧栏的 UP 主：用户自选、可排序；红点 = 有晚于上次点开的新动态 */
import { create } from 'zustand'
import { A, api } from './api'
import { getMe } from './me'
export interface Pin { mid: number; name: string; face: string }
interface PinsState { ready: boolean; pins: Pin[]; lastSeen: Record<number, number>; latest: Record<number, number> }
export const usePins = create<PinsState>(() => ({ ready: false, pins: [], lastSeen: {}, latest: {} }))
let mid = 0
const save = () => {
  const { pins, lastSeen } = usePins.getState()
  // 新固定的 UP 从现在开始算，之后发的才亮红点
  const now = Math.floor(Date.now() / 1000), miss = pins.filter((p) => !lastSeen[p.mid])
  if (miss.length) { for (const p of miss) lastSeen[p.mid] = now; usePins.setState({ lastSeen: { ...lastSeen } }) }
  if (mid) void window.bili.store.set('pins.' + mid, { pins, lastSeen })
}
export const pinsApi = {
  async load() {
    const me = await getMe()
    if (!me.isLogin) { mid = 0; usePins.setState({ ready: true, pins: [], lastSeen: {}, latest: {} }); return }
    mid = me.mid
    let s = await window.bili.store.get<{ pins: Pin[]; lastSeen: Record<number, number> }>('pins.' + mid)
    if (!s) s = { pins: await pinsApi.defaults().catch(() => []), lastSeen: {} } // 首次：用 B 站的“最常访问”
    usePins.setState({ ready: true, pins: s.pins, lastSeen: s.lastSeen ?? {} })
    save(); void pinsApi.refreshDots()
  },
  async defaults(): Promise<Pin[]> {
    const d = await api.get(A + '/x/polymer/web-dynamic/v1/uplist')
    return (d?.items ?? []).map((x: any) => ({ mid: Number(x.mid), name: x.uname, face: x.face }))
  },
  /** 动态流里看到的 (mid, 发布时间) 都喂进来，红点会更准 */
  observe(rows: { mid: number; ts: number }[]) {
    const latest = { ...usePins.getState().latest }
    for (const r of rows) if (r.ts > (latest[r.mid] ?? 0)) latest[r.mid] = r.ts
    usePins.setState({ latest })
  },
  async refreshDots() {
    let offset = ''
    for (let page = 1; page <= 3; page++) {
      const d = await api.get(A + '/x/polymer/web-dynamic/v1/feed/all', { type: 'all', page, offset: offset || undefined }).catch(() => null)
      if (!d?.items) return
      pinsApi.observe(d.items.map((i: any) => ({ mid: Number(i.modules?.module_author?.mid), ts: Number(i.modules?.module_author?.pub_ts) || 0 })))
      if (!d.has_more) return
      offset = d.offset
    }
  },
  set(pins: Pin[]) { usePins.setState({ pins }); save() },
  toggle(p: Pin) { const { pins } = usePins.getState(); pinsApi.set(pins.some((x) => x.mid === p.mid) ? pins.filter((x) => x.mid !== p.mid) : [...pins, p]) },
  seen(id: number) { usePins.setState((s) => ({ lastSeen: { ...s.lastSeen, [id]: Math.floor(Date.now() / 1000) } })); save() },
  hasNew: (s: PinsState, id: number) => (s.latest[id] ?? 0) > (s.lastSeen[id] ?? Infinity),
}
