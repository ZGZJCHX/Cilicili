import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filterRows, shorten } from '../src/renderer/features/video/rows'
const ep = (no: number, label: string, kind = 'ep') => ({ kind, key: kind + no, no, label, parts: 1 }) as any
const rows = [{ kind: 'section', key: 's', title: '正片 2', count: 3 } as any, ep(1, '第 12 天'), ep(1, 'P1', 'page'), ep(2, 'Hello'), ep(12, '结局')]
test('选集搜索', () => {
  assert.equal(filterRows(rows, ' ', true), rows)
  assert.deepEqual(filterRows(rows, 'hello', true).map((r) => r.key), ['ep2'])
  assert.deepEqual(filterRows(rows, '12', true).map((r) => r.key), ['ep12', 'ep1']) // 序号优先，其次标题
  assert.deepEqual(filterRows(rows, '2', true).map((r) => r.key), ['ep2', 'ep1'])
  assert.deepEqual(filterRows(rows, 'p1', false).map((r) => r.key), ['page1'])
})
test('合集标题去掉相同开头', () => {
  const l = ['11', '12', '13', '14'].map((n) => `【作者】努力成为喜欢的角色第${n}天`)
  assert.deepEqual(shorten([...l, '番外']), ['…11天', '…12天', '…13天', '…14天', '番外'])
  assert.deepEqual(shorten(['第1集', '第2集', '第3集', '第4集']), ['第1集', '第2集', '第3集', '第4集'])
})
