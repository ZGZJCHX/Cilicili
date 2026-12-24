/** 播放窗口里正在放的东西；主窗口的侧栏和视频卡片用它 */
import { create } from 'zustand'
export interface Now { title: string; cover: string; playing: boolean; bvid?: string }
export const useNow = create<{ now: Now | null }>(() => ({ now: null }))
export function startNow() { void window.bili.invoke<Now | null>('window:now').then((now) => useNow.setState({ now })); return window.bili.on('now', (now) => useNow.setState({ now })) }
