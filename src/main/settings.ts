import { ipcMain } from 'electron'
import path from 'node:path'
import { DEFAULT_SETTINGS, type DeepPartial, type Settings } from '@shared/ipc'
import { dataDir, emit, readJson, writeJson } from './context'

const merge = <T extends object>(a: T, b: any): T => {
  const out: any = { ...a }
  for (const k of Object.keys(b ?? {})) {
    if (!(k in a) || b[k] === undefined) continue
    out[k] = typeof (a as any)[k] === 'object' && (a as any)[k] ? merge((a as any)[k], b[k]) : b[k]
  }
  return out
}
let cur: Settings | null = null
const file = () => path.join(dataDir(), 'settings.json')
export const getSettings = () => (cur ??= merge(DEFAULT_SETTINGS, readJson(file())))
const subs = new Set<(s: Settings) => void>()
export const onSettings = (cb: (s: Settings) => void) => { subs.add(cb) }
export function setSettings(patch: DeepPartial<Settings>) {
  cur = merge(getSettings(), patch)
  writeJson(file(), cur)
  emit('settings', cur)
  subs.forEach((f) => f(cur!))
  return cur
}
const safeKey = (k: string) => { if (!/^[\w.-]{1,80}$/.test(k) || k === 'settings') throw new Error('bad key'); return path.join(dataDir(), k + '.json') }
export function registerSettings() {
  ipcMain.on('settings:getSync', (e) => { e.returnValue = getSettings() })
  ipcMain.handle('settings:set', (_e, p) => setSettings(p))
  ipcMain.handle('store:get', (_e, k: string) => readJson(safeKey(k)))
  ipcMain.handle('store:set', (_e, k: string, v: unknown) => writeJson(safeKey(k), v))
}
