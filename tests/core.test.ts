import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBig } from '../src/main/json'
import { signWbi, mixinKey } from '../src/main/wbi'
import { av2bv, bv2av } from '../src/renderer/lib/bvid'
test('大整数转字符串，其余不动', () => {
  assert.deepEqual(parseBig('{"a":1151234567890123456,"b":327855471312,"c":"x,1151234567890123456,\\"y","d":0.12345678901234567,"e":[9007199254740993,1]}'),
    { a: '1151234567890123456', b: 327855471312, c: 'x,1151234567890123456,"y', d: 0.12345678901234567, e: ['9007199254740993', 1] })
  assert.equal(parseBig('<html>'), null)
})
test('wbi 签名与公开样例一致', () => {
  const k = mixinKey('https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png', 'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png')
  assert.equal(k, 'ea1db124af3c7062474693fa704f4ff8')
  assert.equal(signWbi({ foo: '114', bar: '514', zab: '1919810' }, k, 1702204169), 'bar=514&foo=114&wts=1702204169&zab=1919810&w_rid=8f6f2b5b3d485fe1886cec6a0be8c5d4')
})
test('av/bv 互转', () => { assert.equal(av2bv(170001), 'BV17x411w7KC'); assert.equal(bv2av('BV17x411w7KC'), 170001) })
