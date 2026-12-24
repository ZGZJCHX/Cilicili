import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeSorted, repliedByMe, repliedState } from '../src/renderer/features/creator-comments/logic'

const c = (rpid: string, o: Partial<{ mid: number; parent: string; rcount: number }> = {}) => ({ rpid, mid: 2, parent: '0', rcount: 0, ...o })

test('还没回复：判断不了返回 null', () => {
  const mine = repliedByMe([c('9', { mid: 1, parent: '5' }), c('5')], 1)
  assert.equal(repliedState(c('5'), mine, true), true)
  assert.equal(repliedState(c('6', { rcount: 3 }), mine, true), false)
  assert.equal(repliedState(c('6', { rcount: 3 }), mine, false), null)
  assert.equal(repliedState(c('7'), mine, false), false)
  assert.equal(repliedState(c('8', { parent: '7' }), mine, false), null)
})

test('多类型合并只放出顺序已确定的部分', () => {
  const r = mergeSorted([{ items: [10, 7], more: true }, { items: [9, 3], more: true }, { items: [8, 1], more: false }], (x) => x)
  assert.deepEqual(r.list, [10, 9, 8, 7])
  assert.equal(r.next, 0)
})
