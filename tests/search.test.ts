import { sampleTest as test } from './_sample'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { hitWords, isRealVideo, seconds, toVideo } from '../src/renderer/features/search/convert'

const fixture = (n: string) => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../fixtures/search', n), 'utf8')).data

test('时长不补零、超过 60 分', () => { assert.equal(seconds('137:7'), 8227); assert.equal(seconds('5:4'), 304) })
test('广告条目被过滤', () => {
  const list = fixture('all-v2-ad.json').result.find((m: any) => m.result_type === 'video').data
  assert.ok(list.some((v: any) => !isRealVideo(v)))
  assert.ok(list.filter(isRealVideo).every((v: any) => v.type === 'video' && !v.biz_data))
})
test('标题去掉标签，命中词单独收集', () => {
  const raw = fixture('type-video.json').result[0], words = new Set<string>()
  hitWords(raw, words)
  assert.ok(words.size > 0)
  assert.ok(!toVideo(raw).title.includes('<em'))
})
