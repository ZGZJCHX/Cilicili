// 什么时候查新版。下载、核对、安装都交给 electron-updater
export const FIRST = 30e3, EVERY = 6 * 3600e3, RETRY = 30 * 60e3
/** 后台该不该查：启动 30 秒后第一次，之后每 6 小时；上次没成的，半小时后再试 */
export function due(o: { now: number; started: number; last?: number; failed?: boolean }) {
  if (o.last === undefined) return o.now - o.started >= FIRST || o.now < o.started
  return o.now < o.last || o.now - o.last >= (o.failed ? RETRY : EVERY)
}
