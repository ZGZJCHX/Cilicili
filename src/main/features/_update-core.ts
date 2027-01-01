// 什么时候查新版。下载、核对、安装都交给 electron-updater
export const FIRST = 3e3, EVERY = 3600e3, RETRY = 5 * 60e3, FRESH = 60e3
/** 后台该不该查：启动 3 秒后第一次，之后每小时；上次没成的，5 分钟后再试；从托盘点开窗口（opened）时，离上次超过 1 分钟就再查 */
export function due(o: { now: number; started: number; last?: number; failed?: boolean; opened?: boolean }) {
  if (o.last === undefined) return o.now - o.started >= FIRST || o.now < o.started
  return o.now < o.last || o.now - o.last >= (o.opened ? FRESH : o.failed ? RETRY : EVERY)
}

/** 收进托盘或退出时装新版留的记号，file 是安装包。托盘里同一版一天内只试一次，装不上也不会反复重启 */
export interface Quiet { version: string; at: number; file: string }
export const mayQuiet = (q: Quiet | null, version: string, now: number) => !(q && q.version === version && Math.abs(now - q.at) < 24 * 3600e3)
/** 装完被安装包拉起来的（带 --updated），而且刚才是在托盘里装的：接着待在托盘，不弹窗口 */
export const stayHidden = (q: Quiet | null, argv: string[], now: number) => !!q && argv.includes('--updated') && now - q.at >= 0 && now - q.at < 3 * 60e3
/** 装到一半时用户又点开了：旧版马上会被安装包关掉，要先让开 */
export const midInstall = (q: Quiet | null, version: string, argv: string[], now: number) => !!q && q.version !== version && !argv.includes('--updated') && !argv.includes(WAITED) && now - q.at >= 0 && now - q.at < 30e3
export const WAITED = '--waited'
