import { sampleTest as test } from './_sample'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { DEFAULT_FILTER, addBlock, ageHours, fromApp, fromWeb, makeFilter, normalizeFilter, parseCount, removeBlock, signed } from '../src/main/features/_feed-core'
import { createHash } from 'node:crypto'
const read = (f: string) => JSON.parse(fs.readFileSync(new URL('../fixtures/home/' + f, import.meta.url), 'utf8'))

test('签名：按 key 排序后拼 appsec', () => {
  const q = signed({ local_id: 0, ts: 0 })
  assert.equal(q.get('sign'), createHash('md5').update('appkey=4409e2ce8ffd12b8&local_id=0&ts=059b43e04ad6965f34319062b478f83dd').digest('hex'))
})
test('数字和时间文字', () => {
  assert.equal(parseCount('55.1万'), 551000); assert.equal(parseCount('1.2亿'), 1.2e8); assert.equal(parseCount('658'), 658); assert.equal(parseCount('-'), 0); assert.equal(parseCount('观看'), undefined)
  assert.equal(ageHours('3小时前'), 3); assert.equal(ageHours('2个月前'), 1440); assert.equal(ageHours('昨天'), 36); assert.equal(ageHours('12-25', new Date(2026, 11, 23))! > 8000, true); assert.equal(ageHours(''), undefined)
})
test('App 样本映射', () => {
  const j = read('app-feed-anon.json'), cards = (j.data?.items ?? j.items).map(fromApp).filter(Boolean)
  assert.equal(cards.length, 10)
  const c = cards[0]
  assert.match(c.bvid, /^BV1\w{9}$/); assert.equal(c.view, 551000); assert.equal(c.danmaku, 658); assert.ok(c.cid && c.duration && c.author.name && c.author.mid); assert.match(c.cover, /^https:/)
  assert.equal(fromApp({ ...(j.data?.items ?? j.items)[0], ad_info: { creative_id: 1 } }), null)
})
test('网页样本去掉广告', () => {
  const j = read('rcmd.json'), items = j.data?.item ?? j.item, cards = items.map(fromWeb).filter(Boolean)
  assert.ok(cards.length && cards.every((c: any) => c.bvid && c.author.mid))
  assert.equal(fromWeb({ goto: 'ad' }), null)
})
test('过滤规则', () => {
  const c = { aid: 1, bvid: 'BV1', title: '标题', cover: '', view: 10000, like: 500, ageH: 48, followed: false, tags: ['数码'], author: { mid: 9, name: 'a' } }
  const f = makeFilter({ ...DEFAULT_FILTER, blockTags: ['篮球', 'NBA', 'CBA', '社会', '时事', '时政', '政治', '选举', '娱乐圈', '明星', '综艺', '八卦', '内娱', '饭圈', '偶像', '选秀'], blockTitleWords: ['NBA', 'CBA', '篮球', '湖人', '勇士队', '詹姆斯', '库里', '东契奇', '字母哥'] })
  assert.equal(f.good(c), true); assert.equal(f.good({ ...c, view: 2000 }), false); assert.equal(f.good({ ...c, view: 4000 }), false); assert.equal(f.good({ ...c, view: 4000, ageH: 3 }), true)
  assert.equal(f.good({ ...c, like: 100 }), false); assert.equal(f.good({ ...c, view: 10, followed: true }), true)
  assert.equal(f.good({ ...c, view: 4000, ageH: undefined }, true), true); assert.equal(f.good({ ...c, view: 4000, ageH: undefined }), false)
  assert.equal(f.blocked({ ...c, tags: ['社会新闻'], followed: true }), true); assert.equal(f.blocked({ ...c, title: 'nba 集锦' }), true); assert.equal(f.blocked(c), false)
})
test('屏蔽和撤销只动新增的部分', () => {
  const f = normalizeFilter({ blockTags: ['篮球'], blockTagsInTitle: ['篮球'] })
  const { filter, added } = addBlock(f, { tags: ['篮球', '股票'], ups: [{ mid: 7, name: 'x' }], videos: ['BV2'] })
  assert.deepEqual(added, { tags: ['股票'], words: [], videos: ['BV2'], ups: [{ mid: 7, name: 'x' }] })
  assert.equal(makeFilter(filter).blocked({ aid: 1, bvid: 'BV1', title: '聊聊股票', cover: '', followed: true, tags: [] }), true)
  assert.deepEqual(removeBlock(filter, added), f)
})
