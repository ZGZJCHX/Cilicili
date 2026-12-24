import { useSyncExternalStore } from 'react'
import type { DeepPartial, Settings } from '@shared/ipc'
let cur: Settings = window.bili.settings.getSync()
const subs = new Set<() => void>()
window.bili.on('settings', (s: Settings) => { cur = s; subs.forEach((f) => f()) })
export const getSettings = () => cur
export const setSettings = (p: DeepPartial<Settings>) => window.bili.settings.set(p)
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
/** const rate = useSettings(s => s.rate)；selector 要返回原值，不要每次新建对象 */
export const useSettings = <T,>(sel: (s: Settings) => T): T => useSyncExternalStore(sub, () => sel(cur))
/** 当前界面缩放（设置 › 界面缩放）。getBoundingClientRect 和 innerWidth 是缩放后的像素，写回 left/top 前要除以它 */
export const cssZoom = () => Number((document.documentElement.style as any).zoom) || 1
