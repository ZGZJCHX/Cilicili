/** B 站消息推送（bilibili.broadcast.v1）的 protobuf 编解码，只实现用到的字段。 */
type Val = bigint | Uint8Array
export type Fields = Map<number, Val[]>
const enc = new TextEncoder(), dec = new TextDecoder()

function varint(n: bigint | number): number[] {
  let v = BigInt.asUintN(64, BigInt(n)); const out: number[] = []
  do { const b = Number(v & 0x7fn); v >>= 7n; out.push(v ? b | 0x80 : b) } while (v)
  return out
}
type In = bigint | number | boolean | string | Uint8Array | undefined
/** 按 [字段号, 值] 编码；proto3 的默认值（0、空）不写 */
export function encode(fields: [number, In][]): Uint8Array {
  const out: number[] = []
  for (const [no, v] of fields) {
    if (v === undefined || v === '' || v === false || v === 0 || v === 0n) continue
    if (typeof v === 'string' || v instanceof Uint8Array) { const b = typeof v === 'string' ? enc.encode(v) : v; out.push(...varint((no << 3) | 2), ...varint(b.length), ...b) }
    else out.push(...varint(no << 3), ...varint(BigInt(v)))
  }
  return Uint8Array.from(out)
}
export function decode(b: Uint8Array): Fields {
  const f: Fields = new Map(); let i = 0
  const read = () => { let v = 0n, s = 0n; for (;;) { if (i >= b.length || s > 63n) throw new Error('帧不完整'); const x = b[i++]; v |= BigInt(x & 0x7f) << s; if (x < 0x80) return BigInt.asUintN(64, v); s += 7n } }
  const take = (n: number) => { if (n < 0 || i + n > b.length) throw new Error('帧不完整'); i += n; return b.subarray(i - n, i) }
  while (i < b.length) {
    const tag = Number(read()), no = tag >>> 3, wire = tag & 7
    const v: Val = wire === 0 ? read() : wire === 2 ? take(Number(read())) : wire === 1 ? take(8) : wire === 5 ? take(4) : (() => { throw new Error('未知类型 ' + wire) })()
    if (!f.has(no)) f.set(no, [])
    f.get(no)!.push(v)
  }
  return f
}
const num = (f: Fields | undefined, no: number) => { const v = f?.get(no)?.at(-1); return typeof v === 'bigint' ? v : 0n }
const bytes = (f: Fields | undefined, no: number) => { const v = f?.get(no)?.at(-1); return v instanceof Uint8Array ? v : new Uint8Array() }
const str = (f: Fields | undefined, no: number) => dec.decode(bytes(f, no))

const SVC = '/bilibili.broadcast.v1.Broadcast/', TYPE = '/bilibili.broadcast.v1.'
export const PATH = { auth: SVC + 'Auth', subscribe: SVC + 'Subscribe', heartbeat: SVC + 'Heartbeat', ack: SVC + 'MessageAck' }
export const WATCH = '/bilibili.broadcast.message.im.Notify/WatchNotify'
export interface Frame { path: string; id: bigint; sequence: bigint; isAck: boolean; ackOrigin: string; msgType: bigint; status: number; type: string; body: Uint8Array }

export const encodeFrame = (path: string, type: string, body: Uint8Array, sequence: number) =>
  encode([[1, encode([[2, sequence]])], [2, path], [3, encode([[1, 'type.googleapis.com' + TYPE + type], [2, body]])]])
export function decodeFrame(b: Uint8Array): Frame {
  const f = decode(b), o = decode(bytes(f, 1)), any = decode(bytes(f, 3))
  return { path: str(f, 2), id: num(o, 1), sequence: num(o, 2), isAck: num(o, 3) === 1n, ackOrigin: str(o, 5), msgType: num(o, 7), status: Number(BigInt.asIntN(32, num(decode(bytes(o, 4)), 1))), type: str(any, 1), body: bytes(any, 2) }
}
export const authFrame = (guid: string, seq: number) => encodeFrame(PATH.auth, 'AuthReq', encode([[1, guid]]), seq)
export const subscribeFrame = (seq: number) => encodeFrame(PATH.subscribe, 'TargetPath', encode([[1, WATCH]]), seq)
export const heartbeatFrame = (seq: number) => encodeFrame(PATH.heartbeat, 'HeartbeatResp', new Uint8Array(), seq)
export const ackFrame = (f: Frame, seq: number) => encodeFrame(PATH.ack, 'MessageAckReq', encode([[1, f.id], [2, f.ackOrigin], [3, f.path], [4, f.msgType]]), seq)
