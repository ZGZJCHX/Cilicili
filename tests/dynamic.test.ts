import { sampleTest as test } from './_sample'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { buildBody, move, toContents } from '../src/renderer/features/composer/payload'
import { cleanNodes, excerpt, visibleItems } from '../src/renderer/features/dynamic/model'

test('正文切成 文字/@/表情 节点', () => {
  assert.deepEqual(toContents('hi @小明 明 [doge][不存在]', { 小明: '42' }, new Set(['[doge]'])), [
    { raw_text: 'hi ', type: 1, biz_id: '' }, { raw_text: '@小明', type: 2, biz_id: '42' }, { raw_text: ' 明 ', type: 1, biz_id: '' },
    { raw_text: '[doge]', type: 9, biz_id: '' }, { raw_text: '[不存在]', type: 1, biz_id: '' }])
})
test('scene 和转发', () => {
  const base = { text: '', atMap: {}, emotes: new Set<string>(), pics: [], mid: 1 }
  assert.equal(buildBody({ ...base, text: 'a' }).dyn_req.scene, 1)
  const r = buildBody({ ...base, repostId: '99' })
  assert.equal(r.dyn_req.scene, 4)
  assert.equal(r.dyn_req.content.contents[0].raw_text, '转发动态')
  assert.equal(r.web_repost_src?.dyn_id_str, '99')
  assert.equal(buildBody({ ...base, text: 'a' }).dyn_req.option, undefined)
  assert.deepEqual(move([1, 2, 3], 0, 2), [2, 3, 1])
})
test('样本动态：带货节点丢掉，摘要不为空', () => {
  const items = visibleItems(['feed_all_p1', 'feed_all_p2', 'feed_all_p3'].flatMap((f) => JSON.parse(fs.readFileSync(`fixtures/dynamic/${f}.json`, 'utf8')).data?.items ?? []))
  assert.ok(items.length > 20)
  for (const i of items) assert.ok(excerpt(i))
  assert.equal(cleanNodes([{ type: 'RICH_TEXT_NODE_TYPE_GOODS', text: 'x' }]).length, 0)
})
