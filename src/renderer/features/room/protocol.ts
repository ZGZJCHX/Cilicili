/** 直播弹幕 WebSocket 协议与消息解析。纯函数，主进程连接和单测共用。格式见 docs/api/live.md §5 */
export const OP = { heartbeat: 2, heartbeatReply: 3, message: 5, auth: 7, authReply: 8 } as const
export interface Packet { op: number; body: any }

const enc = new TextEncoder(), dec = new TextDecoder()

export function encodePacket(op: number, body: unknown = '', ver = 1): Uint8Array<ArrayBuffer> {
  const data = body instanceof Uint8Array ? body : enc.encode(typeof body === 'string' ? body : JSON.stringify(body))
  const out = new Uint8Array(16 + data.length)
  const v = new DataView(out.buffer)
  v.setUint32(0, out.length); v.setUint16(4, 16); v.setUint16(6, ver); v.setUint32(8, op); v.setUint32(12, 1)
  out.set(data, 16)
  return out
}

/** ver: 2 = zlib，3 = brotli */
export type Inflate = (ver: number, data: Uint8Array) => Uint8Array | Promise<Uint8Array>

/** 一帧里可能有多个包；压缩包解开后是若干子包串联。坏数据直接丢掉，不抛 */
export async function decodePackets(buf: Uint8Array, inflate: Inflate, depth = 0): Promise<Packet[]> {
  const out: Packet[] = []
  for (let off = 0; off + 16 <= buf.length;) {
    const v = new DataView(buf.buffer, buf.byteOffset + off)
    const len = v.getUint32(0), head = v.getUint16(4), ver = v.getUint16(6), op = v.getUint32(8)
    if (len < head || head < 16 || off + len > buf.length) break
    const body = buf.subarray(off + head, off + len)
    off += len
    try {
      if (op === OP.message && (ver === 2 || ver === 3)) { if (depth < 2) out.push(...(await decodePackets(await inflate(ver, body), inflate, depth + 1))) }
      else if (op === OP.heartbeatReply) out.push({ op, body: null })
      else out.push({ op, body: body.length ? JSON.parse(dec.decode(body)) : null })
    } catch {}
  }
  return out
}

export interface Emote { url: string; w: number; h: number }
export interface DmEvent {
  type: 'dm'; id: string; uid: number; name: string; text: string; color: number; mode: number; size: number
  guard: number; admin: boolean
  medal?: { level: number; name: string; color: number }
  /** 整条是一个大表情 */
  image?: Emote
  /** 文字里夹带的小表情 */
  emots?: Record<string, string>
}
export interface ScEvent { type: 'sc'; id: string; uid: number; name: string; face: string; price: number; message: string; color: string; bottom: string; end: number }
export type LiveEvent =
  | DmEvent | ScEvent
  | { type: 'scDel'; ids: string[] }
  | { type: 'guard'; id: string; name: string; level: number; num: number }
  | { type: 'enter'; id: string; name: string }
  | { type: 'gift'; id: string; name: string; gift: string; num: number }
  | { type: 'watched'; text: string }
  | { type: 'online'; text: string }
  | { type: 'fans'; fans: number }
  | { type: 'live' }
  | { type: 'preparing' }
  | { type: 'change'; title: string; area: string; parent: string }
  | { type: 'notice'; id: string; text: string }

let seq = 0
const uniq = (p: string) => `${p}${Date.now().toString(36)}-${++seq}`
const obj = (v: any) => (v && typeof v === 'object' ? v : undefined)

/** 极简 protobuf 读取：只取 varint 和长度分隔字段 */
export function readProto(buf: Uint8Array): Map<number, number | Uint8Array> {
  const m = new Map<number, number | Uint8Array>()
  let i = 0
  const varint = () => { let r = 0, mul = 1, b = 0; do { b = buf[i++]; r += (b & 127) * mul; mul *= 128 } while (b & 128 && i < buf.length); return r }
  while (i < buf.length) {
    const tag = varint(), no = Math.floor(tag / 8), wire = tag % 8
    if (wire === 0) m.set(no, varint())
    else if (wire === 2) { const n = varint(); m.set(no, buf.subarray(i, i + n)); i += n }
    else if (wire === 5) i += 4
    else if (wire === 1) i += 8
    else break
  }
  return m
}

export function parseCommand(msg: any): LiveEvent | null {
  const cmd = String(msg?.cmd ?? '').split(':')[0], d = msg?.data
  switch (cmd) {
    case 'DANMU_MSG': {
      const info = msg.info
      if (!Array.isArray(info)) return null
      const meta = info[0] ?? [], user = info[2] ?? [], medal = info[3] ?? []
      let extra: any = {}
      try { extra = JSON.parse(meta[15]?.extra ?? '{}') } catch {}
      const pic = obj(meta[13])
      const emots = obj(extra.emots)
      return {
        type: 'dm', id: extra.id_str || uniq('d'), uid: Number(user[0] ?? 0), name: String(meta[15]?.user?.base?.name || user[1] || ''),
        text: String(info[1] ?? ''), color: Number(meta[3] ?? 0xffffff), mode: Number(meta[1] ?? 1), size: Number(meta[2] ?? 25),
        guard: Number(info[7] ?? 0), admin: !!user[2],
        ...(medal.length ? { medal: { level: medal[0], name: medal[1], color: medal[4] } } : {}),
        ...(pic?.url ? { image: { url: pic.url, w: pic.width || 60, h: pic.height || 60 } } : {}),
        ...(emots ? { emots: Object.fromEntries(Object.entries(emots).map(([k, v]: [string, any]) => [k, v.url])) } : {}),
      }
    }
    case 'SUPER_CHAT_MESSAGE': return d ? parseSuperChat(d) : null
    case 'SUPER_CHAT_MESSAGE_DELETE': return { type: 'scDel', ids: (d?.ids ?? []).map(String) }
    case 'GUARD_BUY': return { type: 'guard', id: uniq('g'), name: String(d?.username ?? ''), level: Number(d?.guard_level ?? 3), num: Number(d?.num ?? 1) }
    case 'SEND_GIFT': return d?.giftName ? { type: 'gift', id: uniq('f'), name: String(d.uname), gift: String(d.giftName), num: Number(d.num ?? 1) } : null
    // pb：2 = 昵称，10 = 礼物子消息（2 = 礼物名，3 = 个数）
    case 'SEND_GIFT_V2': {
      if (!d?.pb) return null
      const f = readProto(Uint8Array.from(atob(d.pb), (c) => c.charCodeAt(0)))
      const name = f.get(2), sub = f.get(10)
      if (!(name instanceof Uint8Array && sub instanceof Uint8Array)) return null
      const g = readProto(sub), gift = g.get(2), num = g.get(3)
      return gift instanceof Uint8Array ? { type: 'gift', id: uniq('f'), name: dec.decode(name), gift: dec.decode(gift), num: typeof num === 'number' ? num : 1 } : null
    }
    case 'INTERACT_WORD_V2': {
      if (!d?.pb) return null
      const f = readProto(Uint8Array.from(atob(d.pb), (c) => c.charCodeAt(0)))
      const name = f.get(2)
      return f.get(5) === 1 && name instanceof Uint8Array ? { type: 'enter', id: uniq('e'), name: dec.decode(name) } : null
    }
    case 'INTERACT_WORD': return d?.msg_type === 1 ? { type: 'enter', id: uniq('e'), name: String(d.uname) } : null
    case 'WATCHED_CHANGE': return d?.text_large ? { type: 'watched', text: d.text_large } : null
    case 'ONLINE_RANK_COUNT': {
      const t = d?.online_count_text ?? d?.online_count
      return t !== undefined ? { type: 'online', text: String(t) } : null
    }
    case 'ROOM_REAL_TIME_MESSAGE_UPDATE': return d?.fans >= 0 ? { type: 'fans', fans: d.fans } : null
    case 'LIVE': return { type: 'live' }
    case 'PREPARING': return { type: 'preparing' }
    case 'ROOM_CHANGE': return d ? { type: 'change', title: d.title, area: d.area_name, parent: d.parent_area_name } : null
    case 'CUT_OFF': return { type: 'notice', id: uniq('n'), text: `直播被切断：${msg.msg ?? ''}` }
    case 'WARNING': return { type: 'notice', id: uniq('n'), text: `超管警告：${msg.msg ?? ''}` }
    case 'ROOM_SILENT_ON': return { type: 'notice', id: uniq('n'), text: '主播开启了房间禁言' }
    case 'ROOM_SILENT_OFF': return { type: 'notice', id: uniq('n'), text: '房间禁言已解除' }
    default: return null
  }
}

export function parseSuperChat(d: any): ScEvent {
  return {
    type: 'sc', id: String(d.id), uid: Number(d.uid ?? 0), name: String(d.uinfo?.base?.name ?? d.user_info?.uname ?? ''), face: String(d.uinfo?.base?.face ?? d.user_info?.face ?? ''),
    price: Number(d.price ?? 0), message: String(d.message ?? ''), color: d.background_bottom_color || '#2a60b2', bottom: d.background_color || '#edf5ff', end: Number(d.end_time ?? 0),
  }
}
