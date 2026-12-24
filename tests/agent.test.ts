import { sampleTest as test } from './_sample'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { choose, clock, fileName, parseTarget, since, type Ctx } from '../src/main/agent/base'
import { comments, pickSub, srt, wrongSub } from '../src/main/agent/read'
import { pickStream } from '../src/main/agent/download'
import { mineOf, notice, say, waiting } from '../src/main/agent/inbox'

test('认目标：编号和各种网址', () => {
  assert.deepEqual(parseTarget('https://www.bilibili.com/video/BV1vCe4zqE8V/?p=3&x=1'), { kind: 'video', bvid: 'BV1vCe4zqE8V', aid: 115071820764668, p: 3 })
  assert.equal(parseTarget('av115071820764668')!.kind === 'video' && (parseTarget('av115071820764668') as any).bvid, 'BV1vCe4zqE8V')
  assert.deepEqual(parseTarget('https://www.bilibili.com/bangumi/play/ep123?from=x'), { kind: 'ep', id: 123 })
  assert.deepEqual(parseTarget('https://www.bilibili.com/opus/1012345678901234567'), { kind: 'dynamic', id: '1012345678901234567' })
  assert.deepEqual(parseTarget('https://t.bilibili.com/1012345678901234567?spm=1'), { kind: 'dynamic', id: '1012345678901234567' })
  assert.deepEqual(parseTarget('https://www.bilibili.com/read/cv42'), { kind: 'article', id: 42 })
  assert.equal(parseTarget('随便一句话'), null)
})
test('分P、时间、文件名', () => {
  const parts = [1, 2, 3, 4, 5].map((n) => ({ n, aid: 1, bvid: 'x', cid: n, title: '', duration: 1 }))
  assert.deepEqual(choose({ parts }).map((p) => p.n), [1]); assert.deepEqual(choose({ parts, want: 4 }).map((p) => p.n), [4])
  assert.deepEqual(choose({ parts }, '1,3-9').map((p) => p.n), [1, 3, 4, 5]); assert.equal(choose({ parts }, 'all').length, 5)
  assert.throws(() => choose({ parts }, '9')); assert.throws(() => choose({ parts }, 'abc'))
  assert.equal(since('24h', 86400e3 * 10), 86400 * 9); assert.equal(since(undefined), 0); assert.throws(() => since('昨天'))
  assert.equal(clock(65), '01:05'); assert.equal(clock(3725), '1:02:05')
  assert.equal(fileName('a/b:c?\n"d"...'), 'a_b_c__ _d_'.replace('__ ', '__')); assert.equal(fileName('...'), '未命名'); assert.equal(fileName('CON'), '_CON')
  assert.ok(!/[\\/:*?"<>|]/.test(fileName('..\\..\\x|y<z>')))
})
test('清晰度：不超过指定档；特殊档要明说', () => {
  const v = (id: number, codecid: number) => ({ id, codecid, codecs: '', bandwidth: 1 }) as any, l = [v(125, 12), v(120, 12), v(120, 13), v(80, 7), v(80, 12), v(64, 7)]
  assert.equal(pickStream(l).id, 120); assert.equal(pickStream(l).codecid, 12); assert.equal(pickStream(l, '1080p60').id, 80); assert.equal(pickStream(l, '1080p').codecid, 7)
  assert.equal(pickStream(l, 'hdr').id, 125); assert.equal(pickStream(l, '8k').id, 120); assert.equal(pickStream(l, '360p').id, 64); assert.equal(pickStream(l, '4k', 'av1').codecid, 13)
  assert.throws(() => pickStream(l, '999p'))
})
test('字幕：选语言、认出配错的、srt', () => {
  const s = (lan: string) => ({ lan, name: lan, ai: /^ai-/.test(lan), url: '' }), l = ['ai-en', 'ai-zh', 'en-US'].map(s)
  assert.equal(pickSub(l)!.lan, 'ai-zh'); assert.equal(pickSub([...l, s('zh-Hans')])!.lan, 'zh-Hans'); assert.equal(pickSub(l, 'en')!.lan, 'ai-en'); assert.equal(pickSub(l, 'ja'), undefined)
  assert.equal(wrongSub('//aisubtitle.hdslb.com/bfs/ai_subtitle/prod/1178336358622533500012345abcdef', 117833635862253, 35000), false)
  assert.equal(wrongSub('//aisubtitle.hdslb.com/bfs/ai_subtitle/prod/1178336358622533500012345abcdef', 999, 35000), true)
  assert.equal(wrongSub('//aisubtitle.hdslb.com/bfs/ai_subtitle/prod/42cafb69862b69be360674c46f3f10bb', 1, 2), false)
  assert.equal(srt([{ from: 3661.5, to: 3662, content: '好' }]), '1\n01:01:01,500 --> 01:01:02,000\n好\n')
})
test('评论：取全部时能翻到底、去重、按赞数排、对不上总数会说明；限流时保留已取到的', async () => {
  const all = Array.from({ length: 45 }, (_, i) => ({ rpid: i + 1, mid: 1, ctime: 1, like: (i * 7) % 45, rcount: 0, member: { uname: 'u' }, content: { message: 'm' + i } }))
  const make = (f: (pn: number) => any): Ctx => ({ api: async (u: string, p: any) => (u.includes('/view') ? { bvid: 'BV1vCe4zqE8V', aid: 1, title: 't', pages: [{ page: 1, cid: 1 }], stat: {}, owner: {} } : f(p.pn)) as any, progress() {}, log() {}, signal: new AbortController().signal })
  // 第 3 页夹一个空页，且第 2 页和第 1 页有重叠
  const pages: Record<number, any[]> = { 1: all.slice(0, 20), 2: all.slice(18, 38), 4: all.slice(38) }
  const o = (await comments(make((pn) => ({ page: { acount: 45 }, replies: pages[pn] ?? [] })), { target: 'BV1vCe4zqE8V', limit: 0, sort: 'likes' })).data as any
  assert.equal(o.comments.length, 45); assert.deepEqual(o.comments.slice(0, 3).map((x: any) => x.likes), [44, 43, 42]); assert.equal(o.notes.length, 0)
  const short = (await comments(make((pn) => ({ page: { acount: 100 }, replies: pages[pn] ?? [] })), { target: 'BV1vCe4zqE8V', limit: 0 })).data as any
  assert.match(short.notes[0], /100 条，实际.*45 条/)
  const cut = (await comments(make((pn) => { if (pn > 1) throw Object.assign(new Error('x'), { code: -404 }); return { page: { acount: 45 }, replies: pages[1] } }), { target: 'BV1vCe4zqE8V', limit: 0 })).data as any
  assert.equal(cut.comments.length, 20); assert.match(cut.notes[0], /中断/)
})
test('回复我的：用真实结构的样例', () => {
  const j = JSON.parse(fs.readFileSync(new URL('../fixtures/message/msgfeed_reply.json', import.meta.url), 'utf8')), d = j.data ?? j.body?.data ?? j
  assert.ok(d.items.length)
  for (const x of d.items) { const n = notice('reply', x, 0); assert.ok(n.user && n.uid && n.time > 1e9 && typeof n.text === 'string' && n.url, JSON.stringify(n)); assert.match(n.what, /我的/); assert.equal(n.isNew, true) }
})
test('作品评论：去掉“回复 @某人”，筛出还没回的', () => {
  const r = (rpid: number, mid: number, parent: number, message: string, pm?: number) => mineOf({ rpid, mid, parent, root: parent, ctime: rpid, oid: 9, type: 1, bvid: 'BVx', member: { uname: 'u' + mid }, content: { message }, parent_info: pm ? { mid: pm, content: { message: '原话' } } : null }, 7)
  const l = [r(1, 2, 0, '一'), r(2, 3, 0, '二'), r(3, 7, 1, '谢谢', 2), r(4, 2, 3, '回复 @我 :不客气', 7), r(5, 3, 1, '回复 @u2 :路过', 2)]
  assert.equal(l[3].text, '不客气'); assert.equal(l[3].to!.user, '我'); assert.equal(l[3].to!.text, '原话')
  assert.deepEqual(waiting(l, 7).map((x) => x.id), ['2', '4'])
})
test('私信内容写成文字', () => {
  const m = (msg_type: number, c: unknown, msg_status = 0) => ({ msg_type, content: JSON.stringify(c), msg_status }) as any
  assert.equal(say(m(1, { content: '你好\n在吗' })), '你好 ⏎ 在吗'); assert.equal(say(m(2, { url: 'https://a/b.png' })), '[图片 https://a/b.png]'); assert.equal(say(m(1, { content: 'x' }, 1)), '[已撤回]')
  assert.equal(say(m(7, { title: '标题', bvid: 'BV1' })), '[分享 标题 https://www.bilibili.com/video/BV1]')
})
