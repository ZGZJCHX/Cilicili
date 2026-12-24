import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickLabels, ticks } from '../src/renderer/features/charts/scale'
test('刻度从 0 起、整数、盖住最大值', () => {
  assert.deepEqual(ticks(0), [0, 1]); assert.deepEqual(ticks(1), [0, 1]); assert.deepEqual(ticks(3), [0, 1, 2, 3])
  for (const m of [7, 23, 278, 1914, 86550]) { const t = ticks(m); assert.ok(t.at(-1)! >= m && t.length <= 6 && t.every(Number.isInteger), m + ':' + t) }
})
test('横轴标签不超出可用位置，最后一项总在', () => { for (const [n, r] of [[90, 8], [7, 20], [30, 5], [2, 1]]) { const p = pickLabels(n, r); assert.ok(p.length <= Math.max(2, r)); assert.equal(p.at(-1), n - 1) } assert.deepEqual(pickLabels(1, 5), [0]) })
test('同类流失曲线按时长缩放，掉到负数后断开', async () => {
  ;(globalThis as any).window = { bili: {} }
  const { alignPeer, change, pending } = await import('../src/renderer/features/creator/data')
  const own = [0, 50, 100].map((t) => ({ duration_key: t, num: 1 }))
  assert.deepEqual(alignPeer(own, [{ duration_key: 100, num: 4000 }, { duration_key: 200, num: 2000 }], 100, 200), [10000, 4000, 2000])
  assert.deepEqual(alignPeer(own, [{ duration_key: 100, num: 4000 }, { duration_key: 200, num: -50 }], 100, 200), [10000, 4000, null])
  assert.deepEqual(change(1554, 3786), { dir: -1, text: '−59%' }); assert.deepEqual(change(10, 18), { dir: -1, text: '−8' }); assert.equal(change(0, 0).text, '持平')
  const r = (rpid: number, mid: number, parent = 0) => ({ rpid, mid, parent }) as any
  assert.deepEqual(pending([r(4, 9), r(3, 1, 2), r(2, 7), r(1, 8)], 1).map((x) => x.rpid), [4, 1])
})
test('图上方的结论：和前一段比、最高的一天、回落后的水平', async () => {
  ;(globalThis as any).window = { bili: {} }
  const { conclude } = await import('../src/renderer/features/creator/data')
  const d0 = Date.parse('2026-12-01T00:00:00+08:00') / 1000, pts = [10, 100, 60, 40, 20, 10, 12, 8].map((total_inc, i) => ({ date_key: d0 + i * 86400, total_inc }))
  assert.equal(conclude({ span: '近 8 天', name: '播放', last: 520, before: '前 8 天', pts }), '近 8 天播放 260，比前 8 天少 50%，12-02 最高，有 100，最近三天平均每天 10')
  assert.equal(conclude({ span: '近 8 天', name: '投币', pts: [] }), '近 8 天的投币还没出')
  assert.equal(conclude({ span: '昨日', name: '投币', now: 0, last: 0, before: '前一天', pts: [] }), '昨日投币 0，和前一天持平')
})
