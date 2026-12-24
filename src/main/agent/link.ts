/** 给 MCP 用的两样东西：在后台拉起本程序的快捷方式、可以直接粘贴的 MCP 配置 */
import { app, ipcMain, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { log } from '../context'

/** 改名前的快捷方式，已经打开的助手还会用到 */
const OLD = 'BiliNeo-agent.lnk'
const exe = process.execPath, dir = path.dirname(exe)
/** MCP 经 explorer 打开它：既能带参数，又不会落进调用方的沙盒。程序换了位置就重写 */
function writeLink(name: string) {
  const lnk = path.join(dir, name)
  try { if (shell.readShortcutLink(lnk).target.toLowerCase() === exe.toLowerCase()) return } catch { /* 还没有 */ }
  if (!shell.writeShortcutLink(lnk, { target: exe, args: '--agent', cwd: dir, description: '在后台启动 Cilicili' })) log('没能写快捷方式', lnk)
}
export function setupLink() {
  if (app.isPackaged) { writeLink('Cilicili-agent.lnk'); if (fs.existsSync(path.join(dir, OLD))) writeLink(OLD) }
  ipcMain.handle('feat:agent:config', () => JSON.stringify({ mcpServers: { cilicili: { command: exe, args: [path.join(app.getAppPath(), 'dist/mcp/server.mjs')], env: { ELECTRON_RUN_AS_NODE: '1' } } } }, null, 2))
}
