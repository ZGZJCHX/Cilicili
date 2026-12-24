import { ipcMain } from 'electron'
import { log } from './context'
export interface FeatureCtx { /** 注册 "<name>:<action>" */ handle(action: string, fn: (...args: any[]) => unknown): void }
export interface Feature { name: string; setup(ctx: FeatureCtx): void }
export function setupFeature(f: Feature) {
  try { f.setup({ handle: (a, fn) => ipcMain.handle(`feat:${f.name}:${a}`, (_e, ...args) => fn(...args)) }) }
  catch (e) { log('feature failed', f.name, e) }
}
