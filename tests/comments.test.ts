import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isLong, tokenize } from '../src/renderer/features/comments/parse'

test('表情、@、时间戳、BV 号', () => {
  const t = tokenize({ message: '@小明 [doge] 2#01:02:03 看 BV1xx411c7mD', members: [{ mid: '5', uname: '小明' }], emote: { '[doge]': { url: 'http://a/b.png', meta: { size: 1 } } } })
  assert.deepEqual(t.map((x) => x.t), ['at', 'text', 'emote', 'text', 'time', 'text', 'link'])
  assert.deepEqual(t[4], { t: 'time', v: '2#01:02:03', sec: 3723, p: 2 })
})
test('广告链接整段删掉，搜索词当纯文本', () => {
  const t = tokenize({ message: '快看 https://b23.tv/cm-1 神吕蒙', jump_url: { 'https://b23.tv/cm-1': { pc_url: 'https://app.biligame.com/x' }, 神吕蒙: { pc_url: '//search.bilibili.com/all', extra: { is_word_search: true } } } })
  assert.deepEqual(t, [{ t: 'text', v: '快看  神吕蒙' }])
})
test('长评判断', () => { assert.equal(isLong('短'), false); assert.equal(isLong('a\n'.repeat(12)), true) })
