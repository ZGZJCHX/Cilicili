import test from 'node:test'
import assert from 'node:assert/strict'
Object.assign(globalThis, { window: { bili: { store: { get: async () => null, set: async () => {} } } } })
const { isShown, withShown } = await import('../src/renderer/lib/hidden')
const p = (mid: number) => ({ mid, name: 'n' + mid, face: '' })
test('默认全部显示，取消一位后新 UP 仍显示', () => {
  const s = withShown({ only: false, ups: [] }, [p(1)], false)
  assert.deepEqual([isShown(s, 1), isShown(s, 2)], [false, true]); assert.equal(isShown(withShown(s, [p(1)], true), 1), true)
})
test('全不选后只显示勾选的，重复勾选不重复', () => {
  const s = withShown(withShown({ only: true, ups: [] }, [p(1), p(2)], true), [p(1)], true)
  assert.equal(s.ups.length, 2); assert.deepEqual([isShown(s, 1), isShown(s, 3)], [true, false]); assert.equal(isShown(withShown(s, [p(1)], false), 1), false)
})
