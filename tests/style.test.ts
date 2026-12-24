import test from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error 脚本没有类型
import { lint } from '../scripts/lint-style.mjs'
test('样式只用设计规范里的档位', () => { const r = lint(); assert.equal(r.length, 0, r.slice(0, 20).map((x: any) => `${x.file}:${x.line} ${x.text} → ${x.why}`).join('\n')) })
