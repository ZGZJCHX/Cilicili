import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, protocol, screen, session, shell, Tray } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { BRIDGE, READONLY, UA, dataDir, log, appWindows, mainWindow, playerWindow, readJson, setMainWindow, setPlayerWindow, writeJson } from './context'
import { request } from './api'
import { registerAuth } from './auth'
import { getSettings, registerSettings } from './settings'
import { registerIdle } from './idle'
import { registerFeatures } from './features/_index'
import { agentBusy, startAgent } from './agent/server'
import { QUIET_MARK, waitInstall } from './features/update'
import { stayHidden, type Quiet } from './features/_update-core'
import { setupLink } from './agent/link'

// 改名前叫 BiliNeo，有旧数据就接着用
app.setPath('userData', process.env.BILI_PROFILE ?? [path.join(app.getPath('appData'), 'BiliNeo')].find((d) => fs.existsSync(d)) ?? path.join(app.getPath('appData'), 'Cilicili'))
app.setAppUserModelId('neo.bili.desktop')
// 正式使用时保留 Chromium 的遮挡检测和后台节流，别和游戏抢性能；播放中由 idle.ts 关掉节流。只有屏幕外的测试窗口需要一直渲染
if (BRIDGE && process.env.BILI_IDLE !== '1') {
  for (const s of ['disable-renderer-backgrounding', 'disable-backgrounding-occluded-windows']) app.commandLine.appendSwitch(s)
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
protocol.registerSchemesAsPrivileged([{ scheme: 'bili', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }])

const RENDERER = path.join(__dirname, '..', 'renderer')
const START = process.env.BILI_DEV_URL ?? 'bili://app/index.html'
const isApp = (u: string) => u.startsWith('bili://app/') || (!!process.env.BILI_DEV_URL && u.startsWith(process.env.BILI_DEV_URL))
let quitting = false
let tray: Tray | null = null

function serveRenderer() {
  protocol.handle('bili', async (req) => {
    const file = path.normalize(path.join(RENDERER, decodeURIComponent(new URL(req.url).pathname)))
    if (!file.startsWith(RENDERER + path.sep)) return new Response('forbidden', { status: 403 })
    if (path.basename(file) !== 'index.html') return net.fetch(pathToFileURL(file).toString())
    // 启动画面在脚本之前就要用对颜色和大小，所以主题和缩放直接写进页面
    const html = await fs.promises.readFile(file, 'utf8'), zoom = Number(getSettings().zoom) || 1
    return new Response(html.replace('<html ', `<html data-theme="${isDark() ? 'dark' : 'light'}" style="zoom:${zoom};--zoom:${zoom}" `), { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  })
}

/** 只给我们自己的窗口补 Referer 和跨域头；内嵌官方页面里只拦广告和埋点 */
function hookNetwork() {
  const s = session.defaultSession
  s.setUserAgent(UA)
  const own = (id?: number) => id !== undefined && appWindows().some((w) => w.webContents.id === id)
  s.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^https:\/\/(cm\.bilibili\.com|data\.bilibili\.com\/(log|v)|api\.bilibili\.com\/x\/(web-show|ad))/.test(d.url) }))
  s.webRequest.onBeforeSendHeaders((d, cb) => {
    if (!own(d.webContentsId) || !/^(https?|wss?):/.test(d.url) || d.url.includes('127.0.0.1') || d.url.includes('localhost')) return cb({})
    const h = d.requestHeaders
    const live = /live-|\/live-bvc\/|chat\.bilibili\.com/.test(d.url)
    h.Referer = live ? 'https://live.bilibili.com/' : 'https://www.bilibili.com/'
    if (h.Origin) h.Origin = live ? 'https://live.bilibili.com' : 'https://www.bilibili.com'
    cb({ requestHeaders: h })
  })
  s.webRequest.onHeadersReceived((d, cb) => {
    if (!own(d.webContentsId) || !/^https?:/.test(d.url) || d.url.includes('localhost')) return cb({})
    const h = Object.fromEntries(Object.entries(d.responseHeaders ?? {}).filter(([k]) => !/^access-control-/i.test(k)))
    cb({ responseHeaders: { ...h, 'Access-Control-Allow-Origin': ['*'], 'Access-Control-Expose-Headers': ['*'], 'Access-Control-Allow-Headers': ['*'] } })
  })
}

/** 自动化测试的窗口：放到屏幕外、不进任务栏、不抢焦点、静音（BILI_SOUND=1 时出声） */
const QUIET = BRIDGE || process.env.BILI_QUIET === '1'
function quiet(w: BrowserWindow) {
  w.setSkipTaskbar(true); w.setFocusable(false); w.setPosition(process.env.BILI_ONSCREEN === '1' ? 0 : -12000, 0) // 测 HDR 亮度时要真的显示在屏幕上
  if (process.env.BILI_SOUND !== '1') w.webContents.setAudioMuted(true)
}

const isDark = () => { const t = getSettings().theme; return t === 'system' ? nativeTheme.shouldUseDarkColors : t === 'dark' }

/** 用户调好的播放窗口默认大小和位置；每次打开都回到这里（data/player-bounds.json 可改） */
const PLAYER_BOUNDS = { x: 99, y: 8, width: 2021, height: 1168 }
/** 把窗口收进它所在屏幕的可用区域（换了小屏、改了分辨率或缩放之后） */
function inside(b: Electron.Rectangle): Electron.Rectangle {
  const a = screen.getDisplayMatching(b).workArea, width = Math.min(b.width, a.width), height = Math.min(b.height, a.height)
  return { width, height, x: Math.max(a.x, Math.min(b.x, a.x + a.width - width)), y: Math.max(a.y, Math.min(b.y, a.y + a.height - height)) }
}
const EDGE = 8, ROOM = .9
/** 播放窗放哪：放得下就用用户调好的；放不下就宽高各留一成、居中。不贴满：贴满了看着像全屏，圆角也看不见（用户 2027-01-02） */
function playerBox(b: Electron.Rectangle): Electron.Rectangle {
  const a = screen.getDisplayMatching(b).workArea, at = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))
  if (b.width <= a.width - 2 * EDGE && b.height <= a.height - 2 * EDGE) return { width: b.width, height: b.height, x: at(b.x, a.x + EDGE, a.x + a.width - b.width - EDGE), y: at(b.y, a.y + EDGE, a.y + a.height - b.height - EDGE) }
  const width = Math.round(Math.min(b.width, a.width * ROOM)), height = Math.round(Math.min(b.height, a.height * ROOM))
  return { width, height, x: a.x + Math.round((a.width - width) / 2), y: a.y + Math.round((a.height - height) / 2) }
}
function watchDisplays() {
  let t: NodeJS.Timeout | undefined
  // 只管装不下的和大半在屏幕外的，用户自己拖出去一点的不动
  const fit = () => { for (const w of appWindows()) { if (QUIET || w.isMaximized() || w.isFullScreen() || w.isMinimized()) continue; const b = w.getBounds(), big = b.width > screen.getDisplayMatching(b).workArea.width || b.height > screen.getDisplayMatching(b).workArea.height, n = big && w === playerWindow() ? playerBox(b) : inside(b); if (n.width < b.width || n.height < b.height || Math.abs(n.x - b.x) > b.width / 2 || Math.abs(n.y - b.y) > b.height / 2) w.setBounds(n) } }
  const later = () => { clearTimeout(t); t = setTimeout(fit, 800) } // 等系统自己挪完
  screen.on('display-metrics-changed', later); screen.on('display-removed', later)
}
function placePlayer(w: BrowserWindow) {
  if (w.isFullScreen() || w.isMaximized()) return
  const b = playerBox(readJson<typeof PLAYER_BOUNDS>(path.join(dataDir(), 'player-bounds.json')) ?? PLAYER_BOUNDS)
  QUIET ? w.setSize(b.width, b.height) : w.setBounds(b) // 测试窗口只定大小，位置留在屏幕外
}
let pendingRoute: unknown = null
function openPlayer(route: unknown) {
  let w = playerWindow()
  if (!w && !route) return
  if (w) {
    if (!route) { /* 只把窗口叫到前面 */ }
    else if (pendingRoute) pendingRoute = route
    else w.webContents.send('push', 'route', route)
    if (w.isMinimized()) w.restore()
    if (!w.isVisible()) { placePlayer(w); QUIET ? w.showInactive() : w.show() } else if (!QUIET) w.focus()
    return
  }
  pendingRoute = route
  w = new BrowserWindow({ width: 2021, height: 1168, minWidth: 880, minHeight: 520, show: false, backgroundColor: isDark() ? '#111214' : '#ffffff', titleBarStyle: 'hidden', icon: path.join(RENDERER, 'icon.ico'), webPreferences: PREFS() })
  if (QUIET) quiet(w)
  setPlayerWindow(w)
  placePlayer(w)
  w.once('ready-to-show', () => (QUIET ? w!.showInactive() : w!.show()))
  // 关闭只是收起：停掉播放并留着窗口，下次打开是瞬间的
  w.on('close', (e) => { if (quitting || QUIET) return; e.preventDefault(); if (w!.isFullScreen()) w!.setFullScreen(false); w!.webContents.send('push', 'player:closed'); w!.hide() })
  w.on('closed', () => setPlayerWindow(null))
  wire(w)
  w.loadURL(START + '?window=player')
}
const PREFS = () => ({ /* 提前渲染镜片用，见 renderer/ui/bake.ts */ enableBlinkFeatures: 'CanvasDrawElement', preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, webviewTag: true, backgroundThrottling: false, spellcheck: false })

function createWindow(hidden = false) {
  const f = path.join(dataDir(), 'window.json')
  const saved = readJson<{ x: number; y: number; width: number; height: number; max: boolean }>(f)
  const ok = saved && screen.getAllDisplays().some(({ workArea: w }) => saved.x < w.x + w.width - 100 && saved.x + saved.width > w.x + 100 && saved.y >= w.y - 20 && saved.y < w.y + w.height - 100)
  const area = screen.getPrimaryDisplay().workArea
  const w = new BrowserWindow({
    ...(ok ? inside(saved) : { width: Math.min(1600, area.width), height: Math.min(980, area.height) }),
    minWidth: 960, minHeight: 600, show: false, backgroundColor: isDark() ? '#111214' : '#ffffff',
    titleBarStyle: 'hidden', icon: path.join(RENDERER, 'icon.ico'),
    webPreferences: PREFS(),
  })
  if (QUIET) quiet(w)
  setMainWindow(w)
  if (!hidden) { if (saved?.max && !QUIET) w.maximize(); w.once('ready-to-show', () => (QUIET ? w.showInactive() : w.show())) }
  else if (saved?.max) w.once('show', () => w.maximize()) // maximize 会把窗口亮出来，等用户点开再做
  const save = () => { if (!w.isDestroyed() && !w.isMinimized() && !w.isFullScreen()) writeJson(f, { ...w.getNormalBounds(), max: w.isMaximized() }) }
  w.on('close', (e) => {
    save()
    if ((!QUIET || process.env.BILI_TRAY === '1') && !quitting && getSettings().closeToTray) { e.preventDefault(); w.webContents.send('push', 'win:hidden'); w.hide() }
  })
  w.on('closed', () => setMainWindow(null))
  wire(w)
  w.loadURL(START + (process.env.BILI_START ? `?start=${process.env.BILI_START}` : ''))
}
/** 测试窗口最大化、全屏会跳到用户的屏幕上，所以只改状态、不真动窗口 */
const fake = new Map<number, { max: boolean; full: boolean }>()
const winState = (w: BrowserWindow) => { const f = fake.get(w.id); return { max: f?.max ?? w.isMaximized(), full: f?.full ?? w.isFullScreen(), focus: QUIET || w.isFocused() } }
function setWin(w: BrowserWindow, p: { max?: boolean; full?: boolean }) {
  if (QUIET) { const s = { ...winState(w), ...p }; fake.set(w.id, { max: s.max, full: s.full }); w.webContents.send('push', 'win:max', s.max); if (p.full !== undefined) w.webContents.send('push', 'win:fullscreen', s.full); return }
  if (p.max !== undefined) p.max ? w.maximize() : w.unmaximize()
  if (p.full !== undefined) w.setFullScreen(p.full)
}
/** 两个窗口共用的事件 */
function wire(w: BrowserWindow) {
  for (const ev of ['enter-full-screen', 'leave-full-screen'] as const) w.on(ev as any, () => w.webContents.send('push', 'win:fullscreen', w.isFullScreen()))
  for (const ev of ['focus', 'blur'] as const) w.on(ev as any, () => w.webContents.send('push', 'win:focus', ev === 'focus'))
  // 窗口按钮的“最大化／还原”图标跟着真实状态走（双击标题行、贴边、Win+方向键都会触发）
  for (const ev of ['maximize', 'unmaximize'] as const) w.on(ev as any, () => w.webContents.send('push', 'win:max', w.isMaximized()))
  // 鼠标侧键
  w.on('app-command', (_e, c) => { if (c === 'browser-backward' || c === 'browser-forward') w.webContents.send('push', 'nav', c === 'browser-backward' ? 'back' : 'forward') })
  w.webContents.on('will-navigate', (e, u) => { if (!isApp(u)) { e.preventDefault(); w.webContents.send('push', 'link', u) } })
  w.webContents.setWindowOpenHandler(({ url }) => { w.webContents.send('push', 'link', url); return { action: 'deny' } })
  w.webContents.on('will-attach-webview', (e, prefs, params) => {
    delete prefs.preload
    Object.assign(prefs, { nodeIntegration: false, contextIsolation: true, sandbox: true })
    if (!/^https:\/\/([\w-]+\.)*bilibili\.com\//.test(params.src)) e.preventDefault()
  })
  w.webContents.on('did-attach-webview', (_e, wc) => {
    wc.setWindowOpenHandler(({ url }) => { w.webContents.send('push', 'link', url); return { action: 'deny' } })
  })
  w.webContents.on('render-process-gone', (_e, d) => { log('renderer gone', d.reason); if (d.reason !== 'clean-exit') w.reload() })
  w.webContents.on('console-message', (e: any) => { if (e.level === 'error') log('[renderer]', e.message, e.sourceId + ':' + e.lineNumber) })
}

const show = () => { if (QUIET) return; const w = mainWindow(); if (!w) return createWindow(); if (w.isMinimized()) w.restore(); w.show(); w.focus() }

function registerIpc() {
  ipcMain.on('env', (e) => { e.returnValue = { readonly: READONLY, bridge: BRIDGE, version: app.getVersion() } })
  ipcMain.handle('api:request', (_e, r) => request(r))
  ipcMain.on('win', (e, a: string, v) => {
    const w = BrowserWindow.fromWebContents(e.sender); if (!w) return
    if (a === 'minimize') w.minimize()
    else if (a === 'max') setWin(w, { max: !winState(w).max })
    else if (a === 'close') w.close()
    else if (a === 'dark') w.setBackgroundColor(v ? '#111214' : '#ffffff')
  })
  ipcMain.handle('win:fullscreen', (e, on: boolean) => { const w = BrowserWindow.fromWebContents(e.sender); if (w) setWin(w, { full: on }) })
  ipcMain.handle('feat:window:state', (e) => { const w = BrowserWindow.fromWebContents(e.sender); return w ? winState(w) : {} })
  ipcMain.handle('feat:window:player', (_e, route) => openPlayer(route))
  ipcMain.handle('feat:window:main', (_e, route) => { show(); mainWindow()?.webContents.send('push', 'route', route) })
  let now: unknown = null
  ipcMain.handle('feat:window:now', (_e, v) => { if (v !== undefined) { now = v; mainWindow()?.webContents.send('push', 'now', v) } return now })
  ipcMain.handle('feat:window:toggle', () => { playerWindow()?.webContents.send('push', 'player:toggle') })
  ipcMain.handle('feat:window:ready', () => { const r = pendingRoute; pendingRoute = null; return r })
  ipcMain.handle('clip:text', (_e, t) => clipboard.writeText(String(t)))
  ipcMain.handle('clip:image', async (_e, u: string) => {
    const r = await request({ url: u, as: 'bytes' })
    if (r.status !== 200) return false
    const img = nativeImage.createFromBuffer(Buffer.from(r.body as ArrayBuffer))
    if (img.isEmpty()) return false
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(img.toPNG())], { type: 'image/png' }) })]); return true
  })
  ipcMain.handle('shell:open', (_e, u: string) => { if (/^https?:\/\//.test(u)) return shell.openExternal(u) })
  ipcMain.handle('shell:saveAs', async (_e, u: string, name: string) => {
    const r = await dialog.showSaveDialog(mainWindow()!, { defaultPath: name.replace(/[\\/:*?"<>|]/g, '_') })
    if (r.canceled || !r.filePath) return false
    const d = await request({ url: u, as: 'bytes', timeout: 120000 })
    if (d.status !== 200) return false
    fs.writeFileSync(r.filePath, Buffer.from(d.body as ArrayBuffer)); return true
  })
}

function createTray() {
  if (QUIET) return
  const icon = path.join(RENDERER, 'tray.ico') // 原版托盘的线框小电视
  if (!fs.existsSync(icon)) return
  tray = new Tray(icon)
  tray.setToolTip('哔哩哔哩')
  tray.setContextMenu(Menu.buildFromTemplate([{ label: '打开', click: show }, { type: 'separator' }, { label: '退出', click: () => { quitting = true; app.quit() } }]))
  tray.on('click', show)
}

if (waitInstall()) app.exit()
else if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_e, argv) => { if (!argv.includes('--agent')) show() })
  app.on('before-quit', () => { quitting = true })
  app.on('window-all-closed', () => { if (!agentBusy()) app.quit() }) // 还在替 agent 下载时先留着，空闲后自己退出
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    serveRenderer(); hookNetwork(); registerSettings(); registerAuth(); registerIpc()
    registerIdle(); watchDisplays()
    registerFeatures()
    // --agent：由 agent 拉起，只在托盘里待着，不弹窗口
    const background = process.argv.includes('--agent')
    if (!background) createWindow(stayHidden(readJson<Quiet>(QUIET_MARK), process.argv, Date.now()))
    createTray(); setupLink(); startAgent()
    log('ready', app.getVersion(), 'electron', process.versions.electron, BRIDGE ? 'bridge' : background ? 'agent' : '')
  }).catch((e) => log('start failed', e))
}
process.on('uncaughtException', (e) => log('uncaught', e))
process.on('unhandledRejection', (e) => log('unhandled', e as Error))
