/** 直播弹幕连接。放在主进程是因为鉴权要带 buvid3，界面拿不到 cookie；brotli 也只有这边能解。 */
import zlib from 'node:zlib'
import { promisify } from 'node:util'
import type { Feature } from '../feature'
import { apiData, cookie, request } from '../api'
import { emit, log } from '../context'
import { OP, decodePackets, encodePacket, parseCommand, type LiveEvent } from '../../renderer/features/room/protocol'

const unbr = promisify(zlib.brotliDecompress), unz = promisify(zlib.inflate)
const inflate = async (ver: number, data: Uint8Array) => new Uint8Array(await (ver === 3 ? unbr(data) : unz(data)))
const FALLBACK = { host: 'broadcastlv.chat.bilibili.com', wss_port: 443 }

let close: (() => void) | null = null

function connect(token: number, roomId: number) {
  let dead = false, ws: WebSocket | null = null, tries = 0
  let beat: NodeJS.Timeout | undefined, retry: NodeJS.Timeout | undefined, flushT: NodeJS.Timeout | undefined
  let queue: LiveEvent[] = []
  const state = (s: 'connecting' | 'open' | 'closed') => emit('live:state', token, s)
  const flush = () => { flushT = undefined; if (!dead && queue.length) emit('live:events', token, queue); queue = [] }
  const again = () => {
    clearInterval(beat)
    if (dead) return
    state('closed')
    clearTimeout(retry)
    retry = setTimeout(open, Math.min(30000, 1000 * 2 ** tries++))
  }
  async function open() {
    if (dead) return
    state('connecting')
    try {
      const nav = await request({ url: 'https://api.bilibili.com/x/web-interface/nav' })
      const uid = Number((nav.body as any)?.data?.mid ?? 0)
      const info = await apiData<{ token: string; host_list: { host: string; wss_port: number }[] }>({
        url: 'https://api.live.bilibili.com/xlive/web-room/v1/index/getDanmuInfo', params: { id: roomId, type: 0 }, wbi: true, referer: 'https://live.bilibili.com/',
      })
      const buvid = await cookie('buvid3')
      if (dead) return
      const hosts = [...info.host_list, FALLBACK], h = hosts[tries % hosts.length]
      const sock = (ws = new WebSocket(`wss://${h.host}:${h.wss_port}/sub`))
      sock.binaryType = 'arraybuffer'
      // 解压是异步的，串起来保证消息顺序
      let chain = Promise.resolve()
      const ping = () => { if (sock.readyState === 1) sock.send(encodePacket(OP.heartbeat)) }
      // 连不上或半天没鉴权成功就换下一个
      const guard = setTimeout(() => sock.close(), 10000)
      sock.onopen = () => sock.send(encodePacket(OP.auth, { uid, roomid: roomId, protover: 3, buvid, support_ack: true, queue_uuid: Math.random().toString(36).slice(2, 10), scene: 'room', platform: 'web', type: 2, key: info.token }))
      sock.onmessage = (e) => {
        chain = chain.then(async () => {
          if (dead || ws !== sock) return
          for (const p of await decodePackets(new Uint8Array(e.data as ArrayBuffer), inflate)) {
            if (p.op === OP.authReply) {
              clearTimeout(guard)
              if (p.body?.code !== 0) return sock.close()
              tries = 0; state('open'); ping(); clearInterval(beat); beat = setInterval(ping, 30000)
            } else if (p.op === OP.message) {
              const ev = parseCommand(p.body)
              if (ev) queue.push(ev)
            }
          }
          if (queue.length > 400) queue = queue.slice(-400)
          if (queue.length && !flushT) flushT = setTimeout(flush, 120)
        }).catch((err) => log('live message', err))
      }
      sock.onclose = () => { clearTimeout(guard); if (ws === sock) again() }
    } catch (e) { log('live connect', e); again() }
  }
  void open()
  return () => { dead = true; clearInterval(beat); clearTimeout(retry); clearTimeout(flushT); ws?.close() }
}

export default {
  name: 'live',
  setup({ handle }) {
    /** 同一时间只看一个直播间；token 由界面给，用来丢掉旧连接的消息 */
    let current = 0
    handle('connect', (token: number, roomId: number) => { close?.(); current = token; close = connect(token, roomId) })
    handle('close', (token: number) => { if (token !== current) return; close?.(); close = null })
  },
} satisfies Feature
