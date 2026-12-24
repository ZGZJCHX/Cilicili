import { sampleTest as test } from './_sample'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { castLines, epId, findEpisodes, hasNames, neighbor, pickEpisode, progressLine, ranges, split, type Season } from '../src/renderer/features/season/data'
import { hasUpdate } from '../src/renderer/features/bangumi/data'

const load = (f: string) => JSON.parse(fs.readFileSync(new URL(`../fixtures/pgc/${f}.json`, import.meta.url), 'utf8')).result as Season

test('预告不混进正片，不重复', () => {
  const s = load('season_guochuang'), { main, extra } = split(s)
  assert.ok(main.every((e) => e.badge !== '预告'))
  const ids = [...main, ...extra.flatMap((g) => g.episodes)].map(epId)
  assert.equal(new Set(ids).size, ids.length)
})
test('默认集取上次看到的，前后集不越界', () => {
  const s = load('season_ep'), { main } = split(s)
  assert.equal(epId(pickEpisode(s, undefined, s.user_status)!), s.user_status.progress?.last_ep_id ?? epId(main[0]))
  assert.equal(neighbor(s, epId(main[0]), -1), undefined)
  assert.equal(epId(neighbor(s, epId(main[0]), 1)!), epId(main[1]))
})
test('分段、声优、更新标记', () => {
  const eps = Array.from({ length: 120 }, (_, i) => ({ title: String(i + 1) })) as any
  assert.deepEqual(ranges(eps).map((r) => r.label), ['1-50', '51-100', '101-120'])
  assert.deepEqual(castLines('面码：茅野爱衣\n旁白'), [{ role: '面码', name: '茅野爱衣' }, { role: '', name: '旁白' }])
  assert.equal(hasUpdate({ is_finish: 0, progress: '看到第40话 1:00', new_ep: { index_show: '更新至第41话' } }), true)
  assert.equal(hasUpdate({ is_finish: 0, progress: '看到第41话', new_ep: { index_show: '更新至第41话' } }), false)
  assert.equal(hasUpdate({ is_finish: 1, progress: '看到第1话', new_ep: { index_show: '全11话' } }), false)
})
test('集名、进度行、找集', () => {
  const s = load('season_ep'), { main } = split(s)
  assert.equal(hasNames(main), true)
  const bare = Array.from({ length: 40 }, (_, i) => ({ title: String(i + 1), long_title: i % 2 ? '' : `第${i + 1}话` })) as any
  assert.equal(hasNames(bare), false)
  assert.equal(findEpisodes(bare, '第12话')[0].title, '12')
  assert.equal(progressLine(s, { ...s.user_status, progress: { last_ep_id: epId(main[2]), last_ep_index: '3', last_time: 1 } }).seen, '看到第 3 话')
  assert.equal(progressLine(s, s.user_status).updated, '全 11 话，已完结')
})
