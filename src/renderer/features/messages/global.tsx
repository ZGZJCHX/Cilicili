/** 常驻：接推送、轮询兜底、点系统通知打开对应会话 */
import { useEffect } from 'react'
import { IS_PLAYER, nav, useNav, usePanel } from '@/lib/nav'
import { every } from '@/lib/idle'
import type { MessageTab, Routes } from '@/lib/types'
import { loadNewer, reset, sync, useChat } from './chat'

/** 从某个通知标签点去别的页面时记下它，再打开面板接着看 */
export const resume: { tab?: MessageTab } = {}

export default function MessagesGlobal() {
  // 播放窗口不管消息，只由主窗口拉取和提醒
  return IS_PLAYER ? null : <Watch />
}
function Watch() {
  // 从消息里点去主窗口的页面时收起面板，不然挡着
  useEffect(() => useNav.subscribe((a, b) => { const m = usePanel.getState().messages; if (a.stack[a.index] === b.stack[b.index] || !m) return; if (m.tab !== 'chat') resume.tab = m.tab; usePanel.setState({ messages: null }) }), [])
  useEffect(() => {
    let t = 0, last = 0
    const soon = (ms: number) => { clearTimeout(t); t = window.setTimeout(() => { last = Date.now(); void sync() }, ms) }
    const state = (push: boolean) => { useChat.setState({ push }); if (push) soon(500) } // 重连后补拉断线期间的
    const offs = [
      window.bili.on('push:message', () => soon(1000)),
      window.bili.on('push:state', state),
      window.bili.on('push:open', (r: Routes['messages']) => nav.go('messages', r)),
      window.bili.on('auth:changed', () => { reset(); soon(1500) }),
    ]
    void window.bili.invoke<boolean>('push:state').then((p) => useChat.setState({ push: p }), () => {})
    const focus = () => { if (Date.now() - last > 5000) soon(200) }
    // 兜底轮询；推送没连上又正开着聊天时查得勤一点。让路模式下两个都停，只靠推送
    offs.push(every(60e3, () => soon(0), { background: true }), every(12e3, () => { const { push, open } = useChat.getState(); if (!push && open && document.hasFocus()) void loadNewer(open) }))
    addEventListener('focus', focus)
    soon(800)
    return () => { clearTimeout(t); offs.forEach((f) => f()); removeEventListener('focus', focus) }
  }, [])
  return null
}
