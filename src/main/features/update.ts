/** 自动更新：用 electron-updater（原版客户端也是它）查 GitHub 上的正式版，打开就查、就下。
 *  下好后三条路都能换上：点“重启更新”；收进托盘后悄悄装好、继续待在托盘；退出时装上。
 *  免安装版只提示，不下载。更新源写在 resources/app-update.yml，由 scripts/pack.mjs 生成 */
import { app, shell } from 'electron'
import { CancellationToken, NsisUpdater } from 'electron-updater'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { UpdateState } from '@shared/ipc'
import type { Feature } from '../feature'
import { BRIDGE, READONLY, emit, log, mainWindow, playerWindow, readJson, writeJson } from '../context'
import { isIdle } from '../idle'
import { getSettings, onSettings } from '../settings'
import { uploading } from './upload'
import { agentBusy } from '../agent/server'
import { WAITED, due, mayQuiet, midInstall, type Quiet } from './_update-core'

const PAGE = 'https://github.com/ZGZJCHX/Cilicili/releases'
/** 测试窗口和没打包的程序不检查 */
const OFF = READONLY || !app.isPackaged
const DIR = path.dirname(process.execPath)
/** 有卸载程序才是安装版 */
const installed = () => fs.existsSync(path.join(DIR, 'Uninstall Cilicili.exe'))

let made: NsisUpdater | null = null
function updater() {
  if (made) return made
  const u = made = new NsisUpdater()
  u.autoDownload = false; u.autoInstallOnAppQuit = true // 装到哪由安装包自己从注册表读，就是现在这个目录
  u.logger = { info: () => {}, warn: (m) => log('update', m), error: () => {} } // 出错由 run() 统一记
  u.on('error', (e) => { if (installing) log('update install', e) }) // 其余时候同一个错误会从 Promise 抛出来
  u.on('download-progress', (p) => { moved = Date.now(); const v = p.percent / 100; if (v - sent < .01) return; sent = v; set({ phase: 'downloading', version: found, progress: v }) })
  return u
}

let state: UpdateState = { phase: 'idle' }
let found: string | undefined, ready: string | undefined, file = '', installing = false
let running: Promise<void> | null = null, job: { stop: CancellationToken; manual: boolean } | null = null
let last: number | undefined, failed = false, sent = 0, moved = 0
/** 这么久没动静就算断了：electron-updater 自己的超时在 Electron 的网络栈上不起作用 */
const STALL = 60e3
function set(s: UpdateState) { state = s; emit('update:state', s) }
/** 回到“已准备好”或“有新版” */
const rest = () => set(ready ? { phase: 'ready', version: ready } : found ? { phase: 'found', version: found, installable: installed() } : { phase: 'latest' })
const human = (e: any) => /ERR_CHECKSUM/.test(e?.code) ? '安装包和发布页上的不一致，已丢弃' : e?.statusCode === 403 || e?.statusCode === 429 ? 'GitHub 暂时不让查，过一会儿再试' : '连不上 GitHub，检查网络后再试'

async function fetchNew(manual: boolean) {
  if (!found || ready || !installed()) return
  const stop = new CancellationToken()
  let stalled = false
  job = { stop, manual }; sent = 0; moved = Date.now()
  const watch = setInterval(() => { if (Date.now() - moved > STALL) { stalled = true; stop.cancel() } }, 5e3)
  set({ phase: 'downloading', version: found, progress: 0 })
  try { file = (await updater().downloadUpdate(stop))[0]; ready = found; log('update ready', ready) } catch (e) { if (stalled || !stop.cancelled) throw e } finally { clearInterval(watch); job = null }
  rest()
}
async function check() {
  if (!ready) set({ phase: 'checking' })
  // 最新的正式版里没有 latest.yml：是有自动更新之前发的，不会比现在新
  let t: NodeJS.Timeout
  const late = new Promise<never>((_, no) => { t = setTimeout(() => { if (!ready) made = null; no(new Error('检查超时')) }, STALL) }) // 卡住的那次会被库记着，换一个新的才能重查
  const r = await Promise.race([updater().checkForUpdates(), late]).catch((e) => { if (e?.code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND') return null; throw e }).finally(() => clearTimeout(t))
  const v = r?.isUpdateAvailable ? r.updateInfo.version : undefined
  if (ready !== v) ready = undefined // 撤回了，或又有更新的一版
  found = v
  rest()
}
/** 同一时间只做一件 */
function run(fn: () => Promise<void>) {
  return (running ??= fn().then(() => { failed = false }, (e) => {
    log('update', e); failed = true
    if (ready) rest(); else set({ phase: 'error', version: found, error: human(e) })
  }).finally(() => { last = Date.now(); running = null }))
}
/** 给前台程序（多半是游戏）让路时不下载。放着视频照样下：有 blockmap，只下变化的部分 */
const busy = () => isIdle()
/** 退出时装不装：下好了、文件还在才装。Windows 关机时 Electron 不发 quit，不会装到一半断电 */
const arm = () => { const ok = !!ready && fs.existsSync(file); if (made) made.autoInstallOnAppQuit = ok; if (ok && !installing) { installing = true; mark(); log('update on quit', ready) } }
/** 放系统临时目录：安装包经资源管理器拉起新版，环境变量和数据目录都可能不同 */
export const QUIET_MARK = path.join(app.getPath('temp'), 'cilicili-update.json')
const mark = () => { try { writeJson(QUIET_MARK, { version: ready!, at: Date.now(), file } satisfies Quiet) } catch (e) { log('update mark', e as Error) } }
/** 启动最先调用。正在装新版就返回 true，由一个小进程等安装包结束再打开，这边直接退出；不然旧版开一下就被关掉，像闪退 */
export function waitInstall() {
  const q = app.isPackaged ? readJson<Quiet>(QUIET_MARK) : null
  if (!midInstall(q, app.getVersion(), process.argv, Date.now())) return false
  const ps = `for($i=0; $i -lt 80 -and (Get-Process | Where-Object { $_.Path -eq $env:CILI_SETUP }); $i++) { Start-Sleep -Milliseconds 300 }; Start-Process $env:CILI_EXE -ArgumentList '${WAITED}'`
  // 要隔一层 cmd start：直接脱离控制台的 powershell 会什么都不做就退出，不脱离又会跟着这边一起结束
  spawnSync('cmd.exe', ['/d', '/s', '/c', `"start "" /b powershell.exe -NoProfile -NonInteractive -Command "${ps}""`], { windowsVerbatimArguments: true, windowsHide: true, stdio: 'ignore', cwd: app.getPath('temp'), env: { ...process.env, CILI_SETUP: q!.file, CILI_EXE: process.execPath } })
  return true
}
/** 在托盘里、没在播、没有上传和 agent 任务、也没有写到一半的字，就悄悄装好，再点开就是新版 */
const resting = () => { const w = mainWindow(); return !!w && !w.isVisible() && !playerWindow()?.isVisible() && isIdle() && !uploading() && !agentBusy() }
const DRAFT = `[...document.querySelectorAll('textarea,input:not([type=checkbox],[type=radio],[type=range]),[contenteditable=true]')].some((e) => !/[搜找]|集数/.test(e.placeholder ?? '') && (e.value ?? e.textContent).trim())`
async function quietly() {
  if (!ready || installing || !getSettings().autoUpdate || !resting() || !fs.existsSync(file) || !mayQuiet(readJson<Quiet>(QUIET_MARK), ready, Date.now())) return
  for (const w of [mainWindow(), playerWindow()]) if (w && await w.webContents.executeJavaScript(DRAFT).catch(() => true)) return
  if (!ready || installing || !resting()) return
  mark()
  installing = true; log('update in tray', ready); updater().quitAndInstall(true, true)
}

export default {
  name: 'update',
  setup({ handle }) {
    handle('state', () => state)
    handle('check', async () => { if (OFF) throw new Error('测试模式不检查更新'); await run(check); if (found && !ready && !failed && getSettings().autoUpdate && !busy()) void run(() => fetchNew(false)) })
    handle('download', () => run(() => fetchNew(true)))
    handle('install', () => {
      if (OFF || !ready) throw new Error('新版还没有准备好')
      if (!fs.existsSync(file)) { ready = undefined; rest(); throw new Error('安装包不见了，可能被杀毒软件删了，请重新下载') }
      installing = true; log('update install', ready); updater().quitAndInstall(true, true)
    })
    handle('page', () => shell.openExternal(PAGE))
    if (BRIDGE) handle('fake', set) // 测试窗口用来看各种状态的样子
    if (OFF) return
    const started = Date.now()
    // 由 agent 在后台拉起时没有窗口，不查；用户打开窗口后照常
    const tick = async (opened = false) => {
      if (!getSettings().autoUpdate || !mainWindow() || running) return
      if (due({ now: Date.now(), started, last, failed, opened })) await run(check)
      if (getSettings().autoUpdate && found && !ready && !failed && installed() && !busy()) await run(() => fetchNew(false))
      await quietly()
    }
    setTimeout(() => void tick(), 3.5e3)
    app.on('before-quit', arm)
    app.on('browser-window-focus', () => { if (Date.now() - started > 3.5e3) void tick(true) }) // 从托盘点开就接着查、接着下
    app.on('browser-window-created', (_e, w) => w.on('hide', () => setTimeout(() => void quietly(), 3e3))) // 等让路状态先定下来（2 秒）
    setInterval(() => void tick(), 30e3).unref() // 查不查由 due() 管；勤看一眼，是为了让路或播放一结束就接着下载
    let auto = getSettings().autoUpdate
    onSettings((s) => {
      if (s.autoUpdate === auto) return
      auto = s.autoUpdate
      if (auto) void tick(); else if (job && !job.manual) job.stop.cancel()
    })
  },
} satisfies Feature
