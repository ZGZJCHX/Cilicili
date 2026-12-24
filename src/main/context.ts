import { app, BrowserWindow } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

export const UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome.split('.')[0]}.0.0.0 Safari/537.36`
/** 开发时：GET 走已登录的旧客户端页面（调试端口 19391），所有写操作拒绝 */
export const BRIDGE = process.env.BILI_BRIDGE === '1'
/** 拒绝一切 POST，给自动化测试用 */
export const READONLY = BRIDGE || process.env.BILI_READONLY === '1'

let win: BrowserWindow | null = null
export const mainWindow = () => (win && !win.isDestroyed() ? win : null)
let playerWin: BrowserWindow | null = null
/** 独立播放窗口，可能还没创建 */
export const playerWindow = () => (playerWin && !playerWin.isDestroyed() ? playerWin : null)
export const setPlayerWindow = (w: BrowserWindow | null) => { playerWin = w }
export const appWindows = () => [mainWindow(), playerWindow()].filter((x): x is BrowserWindow => !!x)
export const setMainWindow = (w: BrowserWindow | null) => { win = w }
/** 向所有窗口推送事件（界面用 window.bili.on 接收） */
export const emit = (event: string, ...args: unknown[]) => { for (const w of appWindows()) w.webContents.send('push', event, ...args) }

export function dataDir() {
  const d = path.join(app.getPath('userData'), 'data')
  fs.mkdirSync(d, { recursive: true })
  return d
}
export function readJson<T>(file: string): T | null {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T } catch { return null }
}
/** 先写临时文件再改名，断电不会留半截 */
export function writeJson(file: string, value: unknown) {
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value))
  fs.renameSync(tmp, file)
}
export function log(...a: unknown[]) {
  const line = `[${new Date().toISOString()}] ${a.map((x) => (x instanceof Error ? x.stack : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`
  try {
    const f = path.join(app.getPath('userData'), 'bili-neo.log')
    if (fs.existsSync(f) && fs.statSync(f).size > 2_000_000) fs.renameSync(f, f + '.old')
    fs.appendFileSync(f, line)
  } catch {}
}
