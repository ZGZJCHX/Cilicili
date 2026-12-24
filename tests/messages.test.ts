import test from 'node:test'
import assert from 'node:assert/strict'
import { PATH, WATCH, ackFrame, authFrame, decode, decodeFrame, encode, encodeFrame, subscribeFrame } from '../src/main/features/_push-proto'
import { commentRef, mergeMsgs, noticeTokens, summary, tokenize, type Msg } from '../src/renderer/features/messages/content'

test('protobuf：已知字节、大整数、负数', () => {
  assert.deepEqual([...encode([[1, 150], [2, 'testing']])], [0x08, 0x96, 0x01, 0x12, 7, 0x74, 0x65, 0x73, 0x74, 0x69, 0x6e, 0x67])
  assert.equal(decode(encode([[1, 7722424917937660123n]])).get(1)![0], 7722424917937660123n)
  assert.equal(BigInt.asIntN(64, decode(encode([[1, -5n]])).get(1)![0] as bigint), -5n)
  assert.throws(() => decode(Uint8Array.of(0x12, 9, 1)))
})
test('推送帧往返', () => {
  const a = decodeFrame(authFrame('GUID', 2))
  assert.equal(a.path, PATH.auth); assert.equal(a.sequence, 2n); assert.equal(a.type, 'type.googleapis.com/bilibili.broadcast.v1.AuthReq')
  assert.equal(new TextDecoder().decode(decode(a.body).get(1)![0] as Uint8Array), 'GUID')
  assert.equal(new TextDecoder().decode(decode(decodeFrame(subscribeFrame(3)).body).get(1)![0] as Uint8Array), WATCH)
  const big = decodeFrame(encode([[1, encode([[1, 7722424917937660123n], [3, true], [4, encode([[1, 16]])], [5, 'o'], [7, 9]])], [2, WATCH]]))
  assert.equal(big.isAck, true); assert.equal(big.status, 16)
  const ack = decode(decodeFrame(ackFrame(big, 4)).body)
  assert.equal(ack.get(1)![0], 7722424917937660123n); assert.equal(ack.get(4)![0], 9n)
  assert.equal(decodeFrame(encodeFrame(PATH.heartbeat, 'HeartbeatResp', new Uint8Array(), 200)).sequence, 200n)
})
const msg = (k: string, s: number, p: Partial<Msg> = {}): Msg => ({ sender_uid: 1, receiver_type: 1, receiver_id: 2, msg_type: 1, content: '{"content":"a"}', msg_seqno: s, msg_key: k, timestamp: s, msg_status: 0, msg_source: 0, ...p })
test('消息合并：去重、排序、撤回、未发出的排最后', () => {
  const r = mergeMsgs([msg('1', 10), msg('x', 0)], [msg('2', 20), msg('1', 10), msg('3', 30, { msg_type: 5, content: '1' })])
  assert.deepEqual(r.map((m) => m.msg_key), ['1', '2', '3', 'x']); assert.equal(r[0].msg_status, 1)
  assert.equal(summary(r[0], 1), '你撤回了一条消息')
})
test('文字分词与系统通知', () => {
  assert.deepEqual(tokenize('看[吃瓜]BV1AyCKzSEde，https://b23.tv/a).好[x]', { '[吃瓜]': 'u' }), [{ text: '看' }, { text: '[吃瓜]', emote: 'u' }, { text: 'BV1AyCKzSEde', url: 'BV1AyCKzSEde' }, { text: '，' }, { text: 'https://b23.tv/a', url: 'https://b23.tv/a' }, { text: ').好[x]' }])
  assert.deepEqual(noticeTokens('{"web":"点 #{链接}{\\"https://a.com\\"} 看"}'), [{ text: '点 ' }, { text: '链接', url: 'https://a.com' }, { text: ' 看' }])
})
test('通知定位到评论', () => {
  assert.deepEqual(commentRef({ native_uri: 'bilibili://video/10000001?page=0&comment_root_id=20000001&comment_secondary_id=20000002', root_id: 0, source_id: 20000002 }), { root: 20000001, rpid: 20000002 })
  assert.deepEqual(commentRef({ native_uri: 'bilibili://comment/detail/11/10000002/20000003/?subType=0&anchor=20000004' }), { root: 20000003, rpid: 20000004 })
  assert.deepEqual(commentRef({ native_uri: 'bilibili://comment/msg_fold/1/1/2/3/', root_id: 0, source_id: 5 }), { root: 5, rpid: 5 })
})
