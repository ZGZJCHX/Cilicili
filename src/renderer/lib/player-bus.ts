/** 播放器与页面之间的契约。实现在 features/player，页面只依赖这个文件。 */
import { create } from 'zustand'
export interface PlayTarget {
  kind: 'video' | 'pgc'
  bvid: string; aid: number; cid: number
  epId?: number; seasonId?: number
  title: string; cover: string; author?: string
  /** 起始秒；不给就用服务器记录的进度 */
  start?: number
  /** 总秒数（已知的话） */
  duration?: number
  /** 从小窗点回来时打开的页面 */
  route: import('./types').Route
  /** 播完自动接着放的下一个；没有就停 */
  next?: () => PlayTarget | null | Promise<PlayTarget | null>
  prev?: () => PlayTarget | null | Promise<PlayTarget | null>
}
interface PlayerState {
  target: PlayTarget | null
  playing: boolean; time: number; duration: number
  /** wide = 网页宽屏；web = 占满窗口；full = 全屏 */
  layout: 'normal' | 'wide' | 'web' | 'full'
}
/** time 约每 250ms 更新一次，别在大组件里整体订阅 */
export const usePlayer = create<PlayerState>(() => ({ target: null, playing: false, time: 0, duration: 0, layout: 'normal' }))
export interface PlayerCommands { seek(sec: number): void; toggle(): void; pause(): void; capture(): Promise<void> }
/** 由播放器实现注册 */
export const playerCommands: { current: PlayerCommands | null } = { current: null }
export const player = {
  /** 播放；同一个 cid 重复调用只更新元数据，不重新加载 */
  play(t: PlayTarget) { usePlayer.setState((s) => ({ target: s.target?.cid === t.cid ? { ...s.target, ...t, start: s.target.start } : t, ...(s.target?.cid === t.cid ? {} : { time: 0, duration: t.duration ?? 0 }) })) },
  close() { usePlayer.setState({ target: null, playing: false, time: 0, layout: 'normal' }) },
  seek: (sec: number) => playerCommands.current?.seek(sec),
  toggle: () => playerCommands.current?.toggle(),
  pause: () => playerCommands.current?.pause(),
}
