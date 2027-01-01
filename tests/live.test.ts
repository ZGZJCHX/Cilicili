import { sampleTest as test } from './_sample'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import fs from 'node:fs'
import { onAirFor } from '../src/renderer/features/live/time'
import { OP, decodePackets, encodePacket, parseCommand, readProto } from '../src/renderer/features/room/protocol'

const inflate = (ver: number, d: Uint8Array) => new Uint8Array(ver === 3 ? zlib.brotliDecompressSync(d) : zlib.inflateSync(d))
const join = (...a: Uint8Array[]) => new Uint8Array(Buffer.concat(a))

test('包头与多包', async () => {
  const p = encodePacket(OP.auth, { uid: 0 })
  assert.equal(new DataView(p.buffer).getUint32(0), p.length)
  const out = await decodePackets(join(p, encodePacket(OP.message, { cmd: 'LIVE' })), inflate)
  assert.deepEqual(out, [{ op: 7, body: { uid: 0 } }, { op: 5, body: { cmd: 'LIVE' } }])
})
test('zlib 和 brotli 子包', async () => {
  const inner = join(encodePacket(OP.message, { cmd: 'A' }), encodePacket(OP.message, { cmd: 'B' }))
  for (const [ver, data] of [[2, zlib.deflateSync(inner)], [3, zlib.brotliCompressSync(inner)]] as const) {
    const out = await decodePackets(encodePacket(OP.message, new Uint8Array(data), ver), inflate)
    assert.deepEqual(out.map((x) => x.body.cmd), ['A', 'B'])
  }
})
test('截断的数据不抛错', async () => {
  assert.deepEqual(await decodePackets(encodePacket(OP.message, { cmd: 'A' }).subarray(0, 18), inflate), [])
})
test('样本消息能解析', () => {
  const sample = JSON.parse(fs.readFileSync(new URL('../fixtures/live/ws-messages.json', import.meta.url), 'utf8'))
  const dm = parseCommand(sample.DANMU_MSG[0])
  assert.equal(dm?.type, 'dm')
  assert.equal(dm?.type === 'dm' && dm.text, '看屏幕')
  assert.equal(parseCommand({ cmd: 'DANMU_MSG:4:0:2', info: sample.DANMU_MSG[0].info })?.type, 'dm')
  for (const m of sample.INTERACT_WORD_V2 ?? []) assert.ok(['enter', undefined].includes(parseCommand(m)?.type))
})
test('protobuf 进房', () => {
  const name = Buffer.from('小明')
  const pb = Buffer.from([8, 0xac, 2, 0x12, name.length, ...name, 0x28, 1]).toString('base64')
  assert.equal(readProto(Buffer.from(pb, 'base64')).get(1), 300)
  const ev = parseCommand({ cmd: 'INTERACT_WORD_V2', data: { pb } })
  assert.equal(ev?.type === 'enter' && ev.name, '小明')
})
test('礼物消息', () => {
  const sample = JSON.parse(fs.readFileSync(new URL('../fixtures/live/ws-messages.json', import.meta.url), 'utf8'))
  const g = parseCommand(sample.SEND_GIFT_V2[0])
  assert.deepEqual(g?.type === 'gift' && [g.gift, g.num], ['人气票', 1])
})
test('已开播多久', () => {
  const now = 1_800_000_000_000, ago = (s: number) => onAirFor(now / 1000 - s, now)
  assert.deepEqual([ago(20), ago(59 * 60), ago(3 * 3600 + 120), ago(95 * 86400), onAirFor(0, now), ago(-30)], ['刚开播', '已播 59 分钟', '已播 3 小时', '已播 95 天', '', '刚开播'])
})
