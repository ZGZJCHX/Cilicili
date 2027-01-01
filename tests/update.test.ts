import test from 'node:test'
import assert from 'node:assert/strict'
import { EVERY, FIRST, FRESH, RETRY, due, mayQuiet, midInstall, stayHidden } from '../src/main/features/_update-core'

test('什么时候查新版', () => {
  const started = 1e12
  assert.equal(due({ now: started + FIRST - 1, started }), false)
  assert.equal(due({ now: started + FIRST, started }), true)
  const last = started + FIRST
  assert.equal(due({ now: last + EVERY - 1, started, last }), false)
  assert.equal(due({ now: last + EVERY, started, last }), true)
  assert.equal(due({ now: last + RETRY, started, last, failed: true }), true)
  assert.equal(due({ now: last + RETRY - 1, started, last, failed: true }), false)
  assert.equal(due({ now: last + FRESH, started, last, opened: true }), true, '从托盘点开时再查一次')
  assert.equal(due({ now: last + FRESH - 1, started, last, opened: true }), false)
  assert.equal(due({ now: last - 1, started, last }), true, '系统时间被往回调过')
})

test('托盘里装新版：同一版一天只试一次，只有装完拉起来的才不弹窗口', () => {
  const at = 1e12, q = { version: '2.2.2', at, file: 'x' }
  assert.equal(mayQuiet(null, '2.2.2', at), true)
  assert.equal(mayQuiet(q, '2.2.2', at + 3600e3), false)
  assert.equal(mayQuiet(q, '2.2.3', at + 3600e3), true)
  assert.equal(mayQuiet(q, '2.2.2', at + 25 * 3600e3), true)
  assert.equal(stayHidden(q, ['x.exe', '--updated'], at + 8e3), true)
  assert.equal(stayHidden(q, ['x.exe'], at + 8e3), false, '用户自己点开的要弹')
  assert.equal(stayHidden(q, ['x.exe', '--updated'], at + 600e3), false)
  assert.equal(midInstall(q, '2.2.1', ['x.exe'], at + 2e3), true, '装到一半又点开')
  assert.equal(midInstall(q, '2.2.2', ['x.exe'], at + 2e3), false, '已经是新版')
  assert.equal(midInstall(q, '2.2.1', ['x.exe', '--waited'], at + 2e3), false, '等过一次就不再等')
  assert.equal(midInstall(q, '2.2.1', ['x.exe'], at + 60e3), false)
  assert.equal(stayHidden(null, ['x.exe', '--updated'], at), false)
})
