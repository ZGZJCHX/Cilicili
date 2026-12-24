// 让路模式：没有窗口在前台、也没有视频在播放（暂停不算在播）时，把 CPU 和显卡让给游戏等前台程序。
import { app, BrowserWindow, ipcMain } from 'electron'
import os from 'node:os'
import { BRIDGE, appWindows, emit, log } from './context'

/** 测试窗口永远拿不到焦点，默认不进入让路模式；BILI_IDLE=1 时照正常规则走，用来测占用 */
const OFF = BRIDGE && process.env.BILI_IDLE !== '1'
const playing = new Map<number, boolean>()
let idle = false, timer: NodeJS.Timeout | undefined, sweep: NodeJS.Timeout | undefined
export const isIdle = () => idle

function priority() {
  for (const p of app.getAppMetrics()) try { os.setPriority(p.pid, idle ? os.constants.priority.PRIORITY_BELOW_NORMAL : os.constants.priority.PRIORITY_NORMAL) } catch {}
}
function apply(next: boolean) {
  if (next === idle) return
  idle = next
  priority()
  emit('idle', next)
  log('idle', next)
}
/** 安静：某个窗口自己没在播、也不在前台。只停它自己的装饰动画并恢复系统节流，别的窗口在播也一样 */
const still = new Map<number, boolean>(), stillTimer = new Map<number, NodeJS.Timeout>()
function checkStill() {
  for (const w of appWindows()) {
    const id = w.webContents.id, busy = w.isFocused() || !!playing.get(id)
    const set = (v: boolean) => { if (w.isDestroyed() || (still.get(id) ?? false) === v) return; still.set(id, v); w.webContents.setBackgroundThrottling(v); w.webContents.send('push', 'still', v) }
    clearTimeout(stillTimer.get(id))
    if (busy) set(false); else stillTimer.set(id, setTimeout(() => set(true), 2000))
  }
}
function check() {
  checkStill()
  clearTimeout(timer)
  const busy = !!BrowserWindow.getFocusedWindow() || [...playing.values()].some(Boolean)
  if (busy) apply(false)
  else timer = setTimeout(() => apply(true), 2000)
}
export function registerIdle() {
  ipcMain.handle('feat:idle:state', (e) => ({ idle, still: still.get(e.sender.id) ?? false }))
  if (OFF) { ipcMain.handle('feat:idle:playing', () => {}); return }
  ipcMain.handle('feat:idle:playing', (e, on: boolean) => {
    const id = e.sender.id
    if (!playing.has(id)) e.sender.once('destroyed', () => { playing.delete(id); check() })
    playing.set(id, on); check()
  })
  app.on('browser-window-focus', check); app.on('browser-window-blur', check)
  // 让路期间新起的子进程也要降优先级
  sweep = setInterval(() => { if (idle) priority() }, 60e3); sweep.unref()
  check()
}
