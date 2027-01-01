import test from 'node:test'
import assert from 'node:assert/strict'
import { EVERY, FIRST, RETRY, due } from '../src/main/features/_update-core'

test('什么时候查新版', () => {
  const started = 1e12
  assert.equal(due({ now: started + FIRST - 1, started }), false)
  assert.equal(due({ now: started + FIRST, started }), true)
  const last = started + FIRST
  assert.equal(due({ now: last + EVERY - 1, started, last }), false)
  assert.equal(due({ now: last + EVERY, started, last }), true)
  assert.equal(due({ now: last + RETRY, started, last, failed: true }), true)
  assert.equal(due({ now: last + RETRY - 1, started, last, failed: true }), false)
  assert.equal(due({ now: last - 1, started, last }), true, '系统时间被往回调过')
})
