/** 视频信息、字幕、评论区 */
import fs from 'node:fs'
import path from 'node:path'
import { A, choose, clock, info, moreParts, blocked, oneLine, partName, sleep, steady, target, vipHint, when, zone, type Ctx, type Info, type Out, type Part } from './base'
import { qualities } from './download'

// ---------- 视频信息 ----------
export async function videos(c: Ctx, a: { targets: string[]; detail?: boolean }): Promise<Out> {
  const data: any[] = []
  for (const [k, raw] of a.targets.entries()) {
    c.progress(`视频信息 ${k + 1}/${a.targets.length}`)
    try {
      const i = await info(c, raw, true), p = choose(i)[0]
      const more = a.detail ? { qualities: await qualities(c, p).catch((e) => ({ error: vipHint(e) })), subtitles: await subtitleList(c, p).then((l) => l.map((s) => s.lan + (s.ai ? '（AI 生成）' : '')), (e) => ({ error: vipHint(e) })) } : {}
      data.push({ ...i, ...more })
    } catch (e) { data.push({ target: raw, error: vipHint(e) }) }
  }
  const text = data.map((i) => i.error && !i.bvid ? `${i.target}：${i.error}` : [
    `# ${i.title}`, `${i.bvid} · av${i.aid} · ${i.url}`, `UP 主 ${i.owner.name}（uid ${i.owner.mid}） · 发布于 ${when(i.published)} · 时长 ${clock(i.duration)}`,
    `播放 ${i.stat.view} · 弹幕 ${i.stat.danmaku} · 评论 ${i.stat.reply} · 点赞 ${i.stat.like}${i.stat.coin === undefined ? '' : ` · 投币 ${i.stat.coin} · 收藏 ${i.stat.favorite} · 分享 ${i.stat.share}`}`,
    i.tags.length && `标签：${i.tags.join('、')}`, `封面：${i.cover}`,
    i.qualities && `可下清晰度：${i.qualities.error ?? i.qualities.map((q: any) => `${q.name}(${q.key})`).join('、')}`,
    i.subtitles && `字幕：${i.subtitles.error ?? (i.subtitles.join('、') || '没有')}`,
    i.parts.length > 1 && `分P（${i.parts.length} 个）：\n${i.parts.slice(0, 200).map((p: Part) => `  P${p.n} ${p.title} ${clock(p.duration)}${p.bvid !== i.bvid ? ' ' + p.bvid : ''}`).join('\n')}${i.parts.length > 200 ? '\n  …' : ''}`,
    i.series && `所属合集《${i.series.title}》（${i.series.videos.length} 个）：\n${i.series.videos.slice(0, 60).map((v: any) => `  ${v.bvid} ${v.title}`).join('\n')}${i.series.videos.length > 60 ? '\n  …' : ''}`,
    `简介：\n${i.desc.trim() || '（空）'}`,
  ].filter(Boolean).join('\n')).join('\n\n---\n\n')
  return { text: `${text}\n\n${zone()}`, data }
}

// ---------- 字幕 ----------
export interface Sub { lan: string; name: string; ai: boolean; url: string }
export interface Line { from: number; to: number; content: string }
/** B 站偶尔会把别的视频的 AI 字幕配过来。原文 AI 字幕的地址里带着 aid+cid，能认出来 */
export const wrongSub = (url: string, aid: number, cid: number) => { const m = /ai_subtitle\/prod\/(\d{12,})/.exec(url); return !!m && !m[1].startsWith(`${aid}${cid}`) && /\/prod\/\d{15,}/.test(url) }
export async function subtitleList(c: Ctx, p: Part): Promise<Sub[]> {
  let out: Sub[] = []
  for (let k = 0; k < 4; k++) {
    const d = await steady(c, () => c.api(A + '/x/player/wbi/v2', { aid: p.aid, cid: p.cid, season_id: p.season, ep_id: p.ep }, { wbi: true }))
    const l: any[] = d.subtitle?.subtitles ?? [], ok = l.filter((s) => s.subtitle_url && !wrongSub(s.subtitle_url, p.aid, p.cid))
    out = ok.map((s) => ({ lan: s.lan, name: s.lan_doc, ai: s.type === 1 || /^ai-/.test(s.lan), url: s.subtitle_url.replace(/^(https?:)?\/\//, 'https://') }))
    if (ok.length === l.length) break // 有空地址或配错的，多问几次通常就对了
    await sleep(500, c.signal)
  }
  return out
}
/** 指定语言 → 人工中文 → AI 中文 → 人工其他 → 剩下的 */
export function pickSub(l: Sub[], lang?: string): Sub | undefined {
  if (lang) { const k = lang.toLowerCase(); return l.find((s) => s.lan.toLowerCase() === k) ?? l.find((s) => s.lan.toLowerCase().replace(/^ai-/, '').startsWith(k)) }
  return l.find((s) => !s.ai && /^zh/i.test(s.lan)) ?? l.find((s) => /^ai-zh/i.test(s.lan)) ?? l.find((s) => !s.ai) ?? l[0]
}
export async function lines(c: Ctx, s: Sub): Promise<Line[]> {
  const r = await steady(c, () => fetch(s.url, { signal: AbortSignal.any([c.signal, AbortSignal.timeout(20000)]) }).then((x) => { if (!x.ok) throw new Error('字幕文件 HTTP ' + x.status); return x.json() as any }))
  return (r.body ?? []).map((x: any) => ({ from: x.from, to: x.to, content: String(x.content ?? '') }))
}
const srtTime = (s: number) => { const ms = Math.max(0, Math.round(s * 1000)), p = (n: number, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}` }
export const srt = (l: Line[]) => l.map((x, i) => `${i + 1}\n${srtTime(x.from)} --> ${srtTime(x.to)}\n${x.content}\n`).join('\n')
export async function subtitles(c: Ctx, a: { targets: string[]; parts?: string; lang?: string; format?: 'text' | 'srt'; save_dir?: string }): Promise<Out> {
  if (a.save_dir) { if (!path.isAbsolute(a.save_dir)) throw new Error('save_dir 要写完整路径'); fs.mkdirSync(a.save_dir, { recursive: true }) }
  const data: any[] = [], out: string[] = []
  for (const [k, raw] of a.targets.entries()) {
    let i: Info, got: Part[]
    try { i = await info(c, raw); got = choose(i, a.parts) } catch (e) { data.push({ target: raw, error: vipHint(e) }); out.push(`${raw}：${vipHint(e)}`); continue }
    for (const p of got) {
      c.progress(`字幕 ${k + 1}/${a.targets.length} ${i.title}${got.length > 1 ? ' P' + p.n : ''}`)
      const head = `# ${i.title}${i.parts.length > 1 ? ` P${p.n} ${p.title}` : ''}\n${p.bvid} · ${clock(p.duration)}`
      try {
        const list = await subtitleList(c, p), s = pickSub(list, a.lang), have = list.map((x) => x.lan + (x.ai ? '（AI）' : '')).join('、')
        if (!s) { data.push({ bvid: p.bvid, part: p.n, title: i.title, error: '没有字幕' }); out.push(`${head}\n${list.length ? `没有 ${a.lang} 字幕，有：${have}` : '这个视频没有可单独取出的字幕（字幕可能直接画在画面上）'}`); continue }
        const l = await lines(c, s)
        data.push({ bvid: p.bvid, part: p.n, title: i.title, partTitle: p.title, lang: s.lan, ai: s.ai, available: list.map((x) => x.lan), lines: l })
const body = a.format === 'srt' ? srt(l) : l.map((x) => `[${clock(x.from)}] ${oneLine(x.content)}`).join('\n')
        let shown = body
        if (a.save_dir) { const f = path.join(a.save_dir, `${partName(i, p)}.${s.lan}.${a.format === 'srt' ? 'srt' : 'txt'}`); fs.writeFileSync(f, body); shown = `已存到 ${f}（${l.length} 句）` }
        out.push(`${head} · 字幕 ${s.name}${s.ai ? '（AI 生成，可能有错字）' : ''}${list.length > 1 ? ` · 还有 ${list.filter((x) => x !== s).map((x) => x.lan).join('、')}` : ''}${moreParts(i, got)}\n${shown}`)
      } catch (e) { data.push({ bvid: p.bvid, part: p.n, title: i.title, error: vipHint(e) }); out.push(`${head}\n没取到：${vipHint(e)}`) }
    }
  }
  return { text: out.join('\n\n'), data }
}

// ---------- 评论区 ----------
export interface Comment { id: string; user: string; uid: string; time: number; likes: number; text: string; pictures?: string[]; location?: string; top?: boolean; upLiked?: boolean; upReplied?: boolean; replyCount: number; replies?: Comment[] }
export const conv = (r: any, top = false): Comment => ({
  id: String(r.rpid_str ?? r.rpid), user: r.member?.uname ?? '', uid: String(r.mid_str ?? r.mid), time: r.ctime, likes: r.like ?? 0, text: r.content?.message ?? '',
  ...(r.content?.pictures?.length ? { pictures: r.content.pictures.map((p: any) => p.img_src) } : {}), ...(r.reply_control?.location ? { location: r.reply_control.location.replace(/^IP属地[:：]/, '') } : {}),
  ...(top ? { top: true } : {}), ...(r.up_action?.like ? { upLiked: true } : {}), ...(r.up_action?.reply ? { upReplied: true } : {}), replyCount: r.rcount ?? 0,
})
export async function area(c: Ctx, raw: string): Promise<{ oid: string; type: number; title: string }> {
  const t = await target(raw)
  if (t.kind === 'article') return { oid: String(t.id), type: 12, title: `专栏 cv${t.id}` }
  if (t.kind === 'dynamic') {
    const d = await steady(c, () => c.api(A + '/x/polymer/web-dynamic/v1/detail', { id: t.id, features: 'itemOpusStyle' })), b = d.item.basic, m = d.item.modules
    const o = m?.module_dynamic?.major?.opus, s = oneLine(o?.title || o?.summary?.text || m?.module_dynamic?.desc?.text || '').slice(0, 60)
    return { oid: String(b.comment_id_str), type: Number(b.comment_type), title: `${m?.module_author?.name ?? ''} 的动态 ${s}` }
  }
  const i = await info(c, raw), p = choose(i)[0]
  return { oid: String(p.aid), type: 1, title: `${i.title} ${p.bvid}` }
}
const SCAN = 6000
export async function comments(c: Ctx, a: { target: string; sort?: 'hot' | 'likes' | 'new'; limit?: number; replies?: 'none' | 'preview' | 'all' }): Promise<Out> {
  const { oid, type, title } = await area(c, a.target), sort = a.sort ?? 'hot', want = a.limit === 0 ? Infinity : a.limit ?? 30, deep = a.replies ?? 'preview'
  const list: Comment[] = [], seen = new Set<string>(), notes: string[] = []
  // 接口没有真正的“按点赞数”排序（热度混了时间等因素），所以全部取回来自己排
  const need = sort === 'likes' ? SCAN : want
  let total = 0, offset = '', counted = 0
  const push = (r: any, top = false) => { const x = conv(r, top); if (seen.has(x.id)) return; seen.add(x.id); counted += 1 + x.replyCount; if (deep !== 'none' && r.replies?.length) x.replies = r.replies.map((y: any) => conv(y)); list.push(x) }
  const say = () => c.progress(`评论 ${list.length} 条主楼（评论区共 ${total} 条，含楼中楼）`)
  /** 中途失败时保留已经取到的 */
  const page = async (f: () => Promise<any>) => { try { return await steady(c, f) } catch (e) { if (!list.length || c.signal.aborted) throw e; notes.push(`取到一半中断：${vipHint(e)}`); return null } }
  if (need > 200) {
    // 要很多时按页码翻：新接口会漏掉一部分、偶尔提前说“到底了”，这个能和总数对上
    for (let pn = 1, empty = 0; list.length < need; pn++) {
      const d = await page(() => c.api(A + '/x/v2/reply', { oid, type, sort: sort === 'new' ? 0 : 1, pn, ps: 20 }))
      if (!d) break
      if (pn === 1) { total = d.page?.acount ?? d.page?.count ?? 0; for (const r of [d.upper?.top, d.top?.upper].filter(Boolean)) push(r, true) }
      for (const r of d.replies ?? []) push(r)
      say()
      // 空页先多看两页，确定真的到底
      if (d.replies?.length) empty = 0; else if (++empty >= (counted < total * 0.98 ? 3 : 1)) break
      await sleep(50, c.signal)
    }
    if (list.length < need && total && counted < total * 0.98) notes.push(`B 站说有 ${total} 条，实际能翻到的主楼加楼中楼一共 ${counted} 条，其余的可能被折叠或隐藏`)
  } else for (let k = 0; list.length < need; k++) {
    const d = await page(() => c.api(A + '/x/v2/reply/wbi/main', { oid, type, mode: sort === 'new' ? 2 : 3, pagination_str: JSON.stringify({ offset }), plat: 1, web_location: 1315875 }, { wbi: true }))
    if (!d) break
    if (!k) { total = d.cursor?.all_count ?? 0; for (const r of d.top_replies ?? []) push(r, true) }
    for (const r of d.replies ?? []) push(r)
    say()
    const next = d.cursor?.pagination_reply?.next_offset
    if (d.cursor?.is_end || !next || next === offset) break
    offset = next
    await sleep(50, c.signal)
  }
  if (sort === 'likes') { if (list.length >= SCAN) notes.push(`评论太多，只在热度最高的 ${list.length} 条主楼里按赞数排`); list.sort((x, y) => y.likes - x.likes) }
  const got = list.slice(0, want === Infinity ? undefined : want)
  if (deep === 'all') for (const [k, x] of got.entries()) {
    if (x.replyCount <= (x.replies?.length ?? 0)) continue
    c.progress(`楼中楼 ${k + 1}/${got.length}`)
    const all: Comment[] = [], ids = new Set<string>()
    try {
      for (let pn = 1; ; pn++) {
        const d = await steady(c, () => c.api(A + '/x/v2/reply/reply', { type, oid, root: x.id, pn, ps: 20 })), l: any[] = d.replies ?? []
        for (const r of l) { const y = conv(r); if (!ids.has(y.id)) { ids.add(y.id); all.push(y) } }
        if (!l.length || pn * 20 >= (d.page?.count ?? 0)) break
        await sleep(50, c.signal)
      }
      x.replies = all
    } catch (e) { if (c.signal.aborted) throw e; notes.push(`${x.user} 那一楼起的回复没取全：${vipHint(e)}`); if (blocked(e)) break }
  }
  const n = got.length + got.reduce((s, x) => s + (x.replies?.length ?? 0), 0)
  const line = (x: Comment) => `${x.user}（uid ${x.uid}） ${when(x.time)} 赞${x.likes}${x.top ? ' [置顶]' : ''}${x.upLiked ? ' [UP赞过]' : ''}${x.location ? ' ' + x.location : ''}：${oneLine(x.text)}${x.pictures ? ` [图片 ${x.pictures.join(' ')}]` : ''}`
  const text = [`# ${title}`, `${{ hot: '按热度', likes: '按赞数从高到低', new: '最新在前' }[sort]}，取到 ${got.length} 条主楼、共 ${n} 条；评论区显示共 ${total} 条（可能含已删除或隐藏的）。${zone()}`, ...notes.map((x) => '注意：' + x), '',
    ...got.map((x, k) => `${k + 1}. ${line(x)}${(x.replies ?? []).map((y) => `\n   ↳ ${line(y)}`).join('')}${x.replyCount > (x.replies?.length ?? 0) ? `\n   （这楼共 ${x.replyCount} 条回复）` : ''}`)].join('\n')
  return { text, data: { title, oid, type, sort, total, notes, comments: got } }
}
