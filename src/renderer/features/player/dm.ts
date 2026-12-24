/** 点播弹幕：分段拉取和 protobuf 解码（docs/api/player.md §5） */
import { A, api } from '@/lib/api'
import type { DanmakuItem } from '@/features/danmaku/engine'
const td = new TextDecoder()
class Reader {
  p = 0
  constructor(private b: Uint8Array, private end = b.length) {}
  get more() { return this.p < this.end }
  /** 变长整数。超过 2^53 的只有 dmid，会失真，所以 dmid 用字符串字段 */
  varint() { let r = 0, m = 1; for (;;) { if (this.p >= this.end) throw new RangeError('弹幕数据不完整'); const x = this.b[this.p++]; r += (x & 127) * m; if (x < 128) return r; m *= 128 } }
  bytes() { const n = this.varint(); if (this.p + n > this.end) throw new RangeError('弹幕数据不完整'); return this.b.subarray(this.p, (this.p += n)) }
  skip(wire: number) { if (wire === 0) this.varint(); else if (wire === 1) this.p += 8; else if (wire === 2) this.bytes(); else if (wire === 5) this.p += 4; else throw new Error('未知字段类型 ' + wire) }
}
export interface DmElem { idStr: string; progress: number; mode: number; fontsize: number; color: number; midHash: string; content: string; weight: number; pool: number }
function elem(b: Uint8Array): DmElem {
  const r = new Reader(b), e: DmElem = { idStr: '', progress: 0, mode: 1, fontsize: 25, color: 0xffffff, midHash: '', content: '', weight: 0, pool: 0 }
  while (r.more) {
    const t = r.varint(), f = t >>> 3, w = t & 7
    if (w === 0 && f === 2) e.progress = r.varint()
    else if (w === 0 && f === 3) e.mode = r.varint()
    else if (w === 0 && f === 4) e.fontsize = r.varint()
    else if (w === 0 && f === 5) e.color = r.varint()
    else if (w === 0 && f === 9) e.weight = r.varint()
    else if (w === 0 && f === 11) e.pool = r.varint()
    else if (w === 2 && f === 6) e.midHash = td.decode(r.bytes())
    else if (w === 2 && f === 7) e.content = td.decode(r.bytes())
    else if (w === 2 && f === 12) e.idStr = td.decode(r.bytes())
    else r.skip(w)
  }
  return e
}
export function decodeSegment(b: Uint8Array): DmElem[] {
  const r = new Reader(b), out: DmElem[] = []
  while (r.more) { const t = r.varint(); if (t === 0x0a) out.push(elem(r.bytes())); else r.skip(t & 7) }
  return out
}

export interface DmRule { id: number; type: number; filter: string }
/** 用户在 B 站设置的屏蔽规则：0 关键词 1 正则 2 发送者 */
export function matcher(rules: DmRule[]): (e: { content: string; midHash: string }) => boolean {
  rules = rules.filter((r) => r.filter?.trim())
  const words = rules.filter((r) => r.type === 0).map((r) => r.filter.toLowerCase()), users = new Set(rules.filter((r) => r.type === 2).map((r) => r.filter))
  const res = rules.filter((r) => r.type === 1).flatMap((r) => { try { return [new RegExp(r.filter.replace(/^\/(.*)\/$/, '$1'), 'i')] } catch { return [] } })
  return (e) => users.has(e.midHash) || words.some((w) => e.content.toLowerCase().includes(w)) || res.some((x) => x.test(e.content))
}
export const SEG = 360
const JSON_START = 0x7b
export async function fetchSegment(cid: number, aid: number, index: number): Promise<DmElem[]> {
  const b = new Uint8Array(await api.get<ArrayBuffer>(A + '/x/v2/dm/wbi/web/seg.so', { type: 1, oid: cid, pid: aid, segment_index: index }, { wbi: true, as: 'bytes' }))
  if (b[0] === JSON_START) throw new Error('弹幕加载失败')
  return decodeSegment(b).filter((e) => e.mode < 8 && e.content)
}
export const toItem = (e: DmElem): DanmakuItem => ({ id: e.idStr, time: e.progress / 1000, text: e.content, mode: e.mode, size: e.fontsize, color: e.color, weight: e.weight })
