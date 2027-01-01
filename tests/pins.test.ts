import test from 'node:test'
import assert from 'node:assert/strict'
import { arrange, completion, decay, recommend, type Watch } from '../src/renderer/features/pins/recommend'
const DAY = 86400, now = 1_800_000_000
const f = (mid: number, o: { mtime?: number; groups?: number[]; rank?: number } = {}) => ({ mid, name: 'n' + mid, face: '', sign: '', mtime: now, groups: [0], rank: mid, ...o })
const w = (mid: number, days = 0, progress = -1, duration = 100): Watch => ({ mid, at: now - days * DAY, progress, duration })
const mids = (l: { mid: number }[]) => l.map((x) => x.mid)
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`)

test('完成度：看完为 1，超出封顶，没有时长为 0', () => {
  assert.deepEqual([[-1, 100], [50, 100], [120, 100], [0, 100], [30, 0]].map(([progress, duration]) => completion({ progress, duration })), [1, .5, 1, 0, 0])
  const r = recommend({ follows: [f(1), f(2)], pinned: [], history: [w(1, 0, 20), w(2)], now })
  assert.deepEqual(mids(r), [2, 1]); near(r[0].score, .5); near(r[1].score, .1)
})
test('14 天半衰期', () => {
  near(decay(14 * DAY), .5); near(decay(28 * DAY), .25); assert.equal(decay(-5), 1)
  const r = recommend({ follows: [f(1), f(2)], pinned: [], history: [w(1, 14), w(2)], now })
  assert.deepEqual(mids(r), [2, 1]); near(r[1].score, .25)
})
test('不出现已固定和未关注的，固定后其余分数不变', () => {
  const s = { follows: [f(1), f(2), f(3)], history: [w(1), w(1), w(2), w(3, 7), w(9), w(9), w(9)], visits: [9, 1, 2], now }
  const all = recommend({ ...s, pinned: [] }), rest = recommend({ ...s, pinned: [1] })
  assert.deepEqual(mids(all), [1, 2, 3]); assert.deepEqual(rest, all.slice(1)); near(all[2].score, .5 * decay(7 * DAY) / 2)
})
test('缺数据源时用其余的照算，都没有就是空的', () => {
  const follows = [f(1, { mtime: now - 800 * DAY }), f(2, { groups: [-10] }), f(3)]
  assert.deepEqual(mids(recommend({ follows, pinned: [], now })), [2, 1])
  assert.deepEqual(mids(recommend({ follows, pinned: [], visits: [3], now })), [3, 2, 1])
  assert.deepEqual(recommend({ follows: [], pinned: [], history: [w(1)], visits: [1], now }), [])
  assert.deepEqual(recommend({ follows: [f(3)], pinned: [], now }), [])
})
test('理由取贡献最大的一项，关注年数封顶 5 年', () => {
  const follows = [f(1), f(2), f(3, { mtime: now - 6.5 * 365.25 * DAY }), f(4, { groups: [-10] }), f(5), f(6, { mtime: now - 100 * DAY })]
  const r = recommend({ follows, pinned: [], history: [w(1), w(1, 1), w(1, 2, 0)], visits: [2], latest: { 5: now, 3: now - 20 * DAY }, now })
  assert.deepEqual(r.map((x) => [x.mid, x.reason]), [[1, '最近看了 2 个视频'], [2, '常去 TA 的主页'], [3, '关注 6 年'], [4, '特别关注'], [5, '最近有更新'], [6, '关注 3 个月']])
  near(r[2].score, .13)
})
test('同分按常访问名次、再按 mid，和传入顺序无关', () => {
  const l = [f(3, { groups: [-10], rank: 0 }), f(2, { groups: [-10], rank: 5 }), f(1, { groups: [-10], rank: 5 })]
  assert.deepEqual(mids(recommend({ follows: l, pinned: [], now })), [3, 1, 2]); assert.deepEqual(mids(recommend({ follows: [...l].reverse(), pinned: [], now })), [3, 1, 2])
})
test('补位：其余不动，撤销后回到原处', () => {
  const p = (...l: number[]) => l.map((mid) => ({ mid }))
  assert.deepEqual(mids(arrange([], p(1, 2, 3))), [1, 2, 3])
  assert.deepEqual(mids(arrange([1, 2, 3], p(2, 3, 4))), [4, 2, 3]); assert.deepEqual(mids(arrange([4, 2, 3], p(1, 2, 3))), [1, 2, 3])
  assert.deepEqual(mids(arrange([1, 2, 3], p(1, 3))), [1, 3]); assert.deepEqual(mids(arrange([1, 2], p(1, 2, 3))), [1, 2, 3])
})
