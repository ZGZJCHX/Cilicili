import test from 'node:test'
import assert from 'node:assert/strict'
import { decode, isSyncRule, itemsOf, merge, patchItems, push, type SyncRule } from '../src/main/features/_block-sync'
import { normalizeFilter, type FeedFilter } from '../src/main/features/_feed-core'

/** 假账号：只有增删，和真接口一样。step 在每次请求前执行，用来插进另一台电脑的动作 */
class Cloud { rules: SyncRule[] = [{ id: 1, type: 0, filter: '剧透' }]; n = 1; writes = 0; full = Infinity; step?: () => Promise<void>
  async add(filter: string) { await this.step?.(); if (this.rules.length >= this.full) throw Object.assign(new Error('满了'), { code: 36003 }); this.writes++; new RegExp(filter); assert.ok(Buffer.byteLength(filter) <= 200); this.rules.push({ id: ++this.n, type: 1, filter }); return this.n }
  async del(r: SyncRule) { await this.step?.(); this.writes++; this.rules = this.rules.filter((x) => x.id !== r.id) }
  async list() { await this.step?.(); return this.rules.filter(isSyncRule) } }
class Pc { base: string[] = []; constructor(public f: FeedFilter, public cloud: Cloud) {}
  async sync() {
    const rules = await this.cloud.list(), m = merge(itemsOf(this.f), rules, new Set(this.base))
    this.f = patchItems(this.f, m.add, m.del)
    const r = await push(m.want, rules, this.cloud); this.base = r.base; return r
  }
  keys() { return [...itemsOf(this.f).keys()].sort() } }
const filter = (x: Partial<FeedFilter> = {}) => normalizeFilter(x)
const many = Array.from({ length: 467 }, (_, i) => `标签${i}${'长'.repeat(i % 4)}`)

test('存进去再读出来一样，特殊符号也不坏', async () => {
  const odd = ['C++', 'a,b', '100%', '(测试)', 'R.E.D', '%2C', 'A=B:C', '[x]{1}|^$\\/', 'a b', '<&>"\'', '😀', '日本語・テスト', 'AC-130_x']
  const f = filter({ blockTags: [...odd, '只标签'], blockTagsInTitle: [...odd, '只标题'], blockTitleWords: odd, blockUps: [{ mid: 7, name: '甲=乙,丙' }, { mid: 8, name: '' }] })
  const c = new Cloud(), a = new Pc(f, c), b = new Pc(filter(), c)
  await a.sync(); await b.sync()
  assert.deepEqual(b.keys(), a.keys()); assert.deepEqual(b.f.blockUps, f.blockUps); assert.equal(c.rules[0].filter, '剧透')
  const w = c.writes; await a.sync(); await b.sync(); assert.equal(c.writes, w)
})
test('几百个标签只占几十条，加一个只动两次', async () => {
  const c = new Cloud(), a = new Pc(filter({ blockTags: many, blockTagsInTitle: many.slice(0, 453) }), c)
  await a.sync(); assert.ok(c.rules.length <= 50, String(c.rules.length)); assert.deepEqual([...decode(c.rules).keys()].sort(), a.keys())
  for (let i = 0; i < 60; i++) { const w = c.writes; a.f = patchItems(a.f, new Map([['T:新' + i, ''], ['I:新' + i, '']]), []); await a.sync(); assert.ok(c.writes - w <= 2) }
  assert.ok(c.rules.length <= 56, String(c.rules.length))
})
test('两台电脑各加各减，最后一样', async () => {
  const c = new Cloud(), a = new Pc(filter({ blockTags: ['甲', '乙', '丙'] }), c), b = new Pc(filter({ blockTags: ['丁'], blockTitleWords: ['词'] }), c)
  await a.sync(); await b.sync(); await a.sync(); assert.deepEqual(a.keys(), b.keys()); assert.equal(a.keys().length, 5)
  a.f = patchItems(a.f, new Map([['W:新词', '']]), ['T:甲']); b.f = patchItems(b.f, new Map([['U:9', '某人']]), ['T:丁'])
  await a.sync(); await b.sync(); await a.sync(); assert.deepEqual(a.keys(), b.keys()); assert.deepEqual(a.keys(), ['T:丙', 'T:乙', 'U:9', 'W:新词', 'W:词'].sort())
  a.f = patchItems(a.f, new Map(), a.keys()); await a.sync(); await b.sync(); assert.equal(b.keys().length, 0); assert.equal(c.rules.length, 2)
  await b.sync(); assert.equal(c.rules.length, 2); b.f = patchItems(b.f, new Map([['T:又来', '']]), []); await b.sync(); await a.sync(); assert.deepEqual(a.keys(), ['T:又来'])
})
test('写不进去时本机不丢，之后能补上', async () => {
  const c = new Cloud(), a = new Pc(filter({ blockTags: many }), c); c.full = 5
  for (let i = 0; i < 2; i++) { assert.equal((await a.sync()).error.code, 36003); assert.equal(a.keys().length, 467) }
  c.full = Infinity; await a.sync(); assert.equal(decode(c.rules).size, 467); assert.equal(a.keys().length, 467)
})
test('记录一下子全没了，重新上传而不是跟着清空', async () => {
  const c = new Cloud(), a = new Pc(filter({ blockTags: many }), c)
  await a.sync(); c.rules = []; await a.sync(); assert.equal(a.keys().length, 467); assert.equal(decode(c.rules).size, 467)
})
test('不认识的新格式不删也不读', async () => {
  const c = new Cloud(); c.rules.push({ id: 99, type: 1, filter: 'Cilicili屏蔽V9:abc' }); const a = new Pc(filter({ blockTags: ['甲'] }), c)
  await a.sync(); assert.ok(c.rules.some((r) => r.id === 99)); assert.deepEqual(a.keys(), ['T:甲'])
})
test('满了以后取消屏蔽，照样能删掉腾位置', async () => {
  const c = new Cloud(), a = new Pc(filter({ blockTags: many, blockTitleWords: ['词'] }), c); await a.sync(); c.full = c.rules.length
  a.f = patchItems(a.f, new Map(), ['W:词']); assert.equal((await a.sync()).error, undefined); assert.equal(decode(c.rules).size, 467); assert.ok(c.rules.length < c.full)
})
test('两台电脑同时改，在任何一步撞上都不丢', async () => {
  for (let at = 0; at < 8; at++) for (const swap of [false, true]) {
    const c = new Cloud(), a = new Pc(filter({ blockTags: many.slice(0, 120) }), c), b = new Pc(filter(), c); await a.sync(); await b.sync()
    b.f = patchItems(b.f, new Map([['T:乙加的', '']]), ['T:' + many[3]]); if (swap) a.f = patchItems(a.f, new Map([['T:甲加的', '']]), ['T:' + many[50]])
    let n = 0; c.step = async () => { if (n++ === at) { const s = c.step; c.step = undefined; await a.sync(); c.step = s } }
    await b.sync(); c.step = undefined
    for (let i = 0; i < 3; i++) { await a.sync(); await b.sync() }
    assert.deepEqual(a.keys(), b.keys()); const k = new Set(a.keys())
    for (const x of many.slice(0, 120)) if (x !== many[3] && !(swap && x === many[50])) assert.ok(k.has('T:' + x), `第 ${at} 步丢了 ${x}`)
    assert.ok(k.has('T:乙加的')); if (swap) assert.ok(k.has('T:甲加的'))
  }
})
test('B 站改了大小写，不会一直重写', async () => {
  const c = new Cloud(), a = new Pc(filter({ blockTags: ['NBA', 'CBA'] }), c), add = c.add.bind(c)
  c.add = async (x) => { const id = await add(x); c.rules.at(-1)!.filter = x.replace(/NBA|CBA/g, (y) => y.toLowerCase()); return id }
  for (let i = 0; i < 3; i++) await a.sync(); const w = c.writes; await a.sync(); assert.equal(c.writes, w); assert.deepEqual(a.keys(), ['T:cba', 'T:nba'])
})
test('屏蔽词内容为空也不报错', () => { assert.equal(isSyncRule({ filter: null as any }), false) })
