import { randomUUID } from 'node:crypto'
import { Notification, session } from 'electron'
import type { Feature } from '../feature'
import { READONLY, UA, emit, log, mainWindow } from '../context'
import { PATH, ackFrame, authFrame, decodeFrame, heartbeatFrame, subscribeFrame } from './_push-proto'

const URL_ = 'wss://broadcast.chat.bilibili.com:7826/sub'
let ws: WebSocket | null = null
let ready = false, seq = 2, missed = 0, tries = 0
let beat: NodeJS.Timeout | undefined, retry: NodeJS.Timeout | undefined

const setReady = (v: boolean) => { if (ready !== v) { ready = v; emit('push:state', v) } }
function stop() {
  clearInterval(beat); clearTimeout(retry); beat = retry = undefined
  const w = ws; ws = null
  try { w?.close() } catch {}
  setReady(false)
}
/** 断线后 20 / 40 / 60 秒重连，之后一直 60 秒 */
function again() { stop(); retry = setTimeout(() => void connect(), Math.min(3, ++tries) * 20e3) }

async function connect() {
  stop()
  if (READONLY) return // 测试模式没有登录凭据，界面会自己轮询
  const jar = await session.defaultSession.cookies.get({ url: 'https://broadcast.chat.bilibili.com' })
  if (!jar.some((c) => c.name === 'SESSDATA')) return
  if (ws) return
  let w: WebSocket
  // Node 的 WebSocket 比浏览器标准多一个 headers 选项
  try { w = new (WebSocket as any)(URL_, { protocols: ['proto'], headers: { Cookie: jar.map((c) => `${c.name}=${c.value}`).join('; '), Origin: 'https://message.bilibili.com', 'User-Agent': UA } }) }
  catch (e) { log('push', e); return again() }
  ws = w; seq = 2; missed = 0
  w.binaryType = 'arraybuffer'
  const send = (b: Uint8Array) => { if (w.readyState === WebSocket.OPEN) w.send(b as Uint8Array<ArrayBuffer>) }
  w.onopen = () => {
    send(authFrame(randomUUID(), seq++))
    beat = setInterval(() => { if (++missed > 3) return again(); send(heartbeatFrame(seq++)) }, 20e3)
  }
  w.onmessage = (e) => {
    if (ws !== w || !(e.data instanceof ArrayBuffer)) return
    missed = 0
    try {
      const f = decodeFrame(new Uint8Array(e.data))
      if (f.isAck) send(ackFrame(f, seq++))
      if (f.path === PATH.auth) { if (f.status) { log('push auth', f.status); return again() } send(subscribeFrame(seq++)) }
      else if (f.path === PATH.subscribe) { tries = 0; setReady(true) }
      // 业务包只当"有新东西"的信号，具体内容由界面走接口增量拉，不依赖没公开的格式
      else if (f.path.includes('WatchNotify')) emit('push:message')
    } catch (err) { log('push frame', err) }
  }
  w.onclose = () => { if (ws === w) again() }
  w.onerror = () => {}
}

const shown = new Set<Notification>()
export default {
  name: 'push',
  setup({ handle }) {
    handle('state', () => ready)
    /** 窗口在前台时不弹；点通知把 route 发回界面 */
    handle('notify', (n: { title: string; body: string; route: unknown }) => {
      const w = mainWindow()
      if (!w || w.isFocused() || !Notification.isSupported()) return false
      const t = new Notification({ title: n.title, body: n.body, silent: false })
      shown.add(t) // 不留引用会被回收，点击就没反应了
      t.on('click', () => { const m = mainWindow(); if (m) { if (m.isMinimized()) m.restore(); m.show(); m.focus(); emit('push:open', n.route) } shown.delete(t) })
      t.on('close', () => shown.delete(t))
      t.show()
      return true
    })
    let t: NodeJS.Timeout | undefined
    session.defaultSession.cookies.on('changed', (_e, c) => { if (c.name === 'SESSDATA') { clearTimeout(t); t = setTimeout(() => { tries = 0; void connect() }, 1000) } })
    void connect()
  },
} satisfies Feature
