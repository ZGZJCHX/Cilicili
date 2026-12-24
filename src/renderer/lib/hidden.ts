/** 关注页显示哪些 UP：动态流、动态卡片共用的唯一设置，只存本机，不影响关注关系。
 *  only=false：全部显示，ups 是取消勾选的（新关注的自动显示）；only=true：只显示 ups 里勾选的 */
import { create } from 'zustand'
import type { Pin } from './pins'
export interface Shown { only: boolean; ups: Pin[] }
const KEY = 'shown-ups'
export const useShown = create<Shown>(() => ({ only: false, ups: [] }))
void Promise.all([window.bili.store.get<Shown>(KEY), window.bili.store.get<Pin[]>('hidden-ups')]).then(([now, old]) => {
  if (now) useShown.setState(now); else if (old?.length) useShown.setState({ only: false, ups: old }) // 旧版的“不看”名单
}, () => {})
export const setShown = ({ only, ups }: Shown) => { useShown.setState({ only, ups }); void window.bili.store.set(KEY, { only, ups }) }
export const isShown = (s: Shown, mid: number) => s.ups.some((x) => x.mid === mid) === s.only
/** 把一批 UP 设为显示或不显示 */
export function withShown(s: Shown, list: Pin[], show: boolean): Shown {
  const mids = new Set(list.map((x) => x.mid)), rest = s.ups.filter((x) => !mids.has(x.mid))
  return { only: s.only, ups: show === s.only ? [...rest, ...list.map(({ mid, name, face }) => ({ mid, name, face }))] : rest }
}
