import test from 'node:test'
import assert from 'node:assert/strict'
import { Lanes, type Kind, type Shape } from '../src/renderer/features/danmaku/lanes'

const W = 1000, H = 400, L = 20
const make = (o = {}) => new Lanes({ width: W, height: H, laneH: L, area: 1, gap: 10, layers: 1, ...o })
const S = (o: Partial<Shape>): Shape => ({ kind: 'scroll', birth: 0, w: 100, rows: 1, v: 100, hold: 4, ...o })
let seed = 7
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647

test('同时出现的滚动弹幕依次往下排，放满后丢弃', () => {
  const l = make({ area: 0.25 })
  assert.deepEqual([0, 1, 2, 3, 4].map(() => l.place(S({}))), [0, 20, 40, 60, 80])
  assert.equal(l.place(S({})), null)
  assert.notEqual(l.place(S({}), true), null)
})
test('尾巴完全进场并留出间距后，同轨道可以接着用', () => {
  const l = make({ area: 0.05 })
  assert.equal(l.place(S({})), 0)
  assert.equal(l.place(S({ birth: 1.05 })), null)
  assert.equal(l.place(S({ birth: 1.1 })), 0)
})
test('更快的弹幕会追尾时不放进同一轨道', () => {
  const l = make({ area: 0.05 })
  l.place(S({}))
  assert.equal(l.place(S({ birth: 2, v: 200 })), null)
  assert.equal(l.place(S({ birth: 6, v: 200 })), 0)
})
test('逆向弹幕不和正向弹幕共用未清空的轨道', () => {
  const l = make({ area: 0.05 })
  l.place(S({}))
  assert.equal(l.place(S({ kind: 'reverse', birth: 5 })), null)
  assert.equal(l.place(S({ kind: 'reverse', birth: 11 })), 0)
})
test('顶部往下排、底部往上排，到时释放', () => {
  const l = make({ area: 0.1 })
  assert.deepEqual([l.place(S({ kind: 'top' })), l.place(S({ kind: 'top' })), l.place(S({ kind: 'top', birth: 3.9 })), l.place(S({ kind: 'top', birth: 4 }))], [0, 20, null, 0])
  assert.deepEqual([l.place(S({ kind: 'bottom' })), l.place(S({ kind: 'bottom' }))], [380, 360])
})
test('大字号占多行，不会超出区域', () => {
  const l = make({ area: 0.15 })
  assert.equal(l.place(S({ rows: 2 })), 0)
  assert.equal(l.place(S({ rows: 2 })), null)
  assert.equal(l.place(S({})), 40)
  assert.equal(make({ area: 0.05 }).place(S({ rows: 9 })), 0)
})
test('随机 3000 条：任意时刻同层不重叠', () => {
  const l = make(), all: (Shape & { y: number })[] = []
  let t = 0
  for (let i = 0; i < 3000; i++) {
    t += rnd() * 0.08
    const w = 30 + rnd() * 500, kind: Kind = rnd() < 0.1 ? 'reverse' : 'scroll'
    const s = S({ birth: t, w, v: 100 + w * 0.1, kind, rows: rnd() < 0.1 ? 2 : 1 })
    const y = l.place(s)
    if (y !== null) all.push({ ...s, y })
  }
  assert.ok(all.length > 500)
  const x = (s: Shape, at: number) => s.kind === 'reverse' ? (at - s.birth) * s.v - s.w : W - (at - s.birth) * s.v
  for (let at = 0; at < t; at += 0.25) {
    const on = all.filter((s) => at >= s.birth && at < s.birth + (W + s.w) / s.v)
    for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) {
      const a = on[i], b = on[j]
      if (a.y + a.rows * L <= b.y || b.y + b.rows * L <= a.y) continue
      const xa = x(a, at), xb = x(b, at)
      assert.ok(xa + a.w <= xb + 1e-6 || xb + b.w <= xa + 1e-6, `重叠 t=${at}`)
    }
  }
})
