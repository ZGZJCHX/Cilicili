/** 给 agent 用的只读能力：公共部分。不依赖 electron，方便单测。 */
import type { ApiRequest } from '@shared/ipc'
import { bv2av, av2bv } from '@/lib/bvid'

export const A = 'https://api.bilibili.com', VC = 'https://api.vc.bilibili.com', MSG = 'https://message.bilibili.com/'
export interface Ctx {
  /** 成功返回 data，失败抛错。这里只允许 GET */
  api<T = any>(url: string, params?: Record<string, unknown>, o?: Pick<ApiRequest, 'wbi' | 'referer' | 'timeout'>): Promise<T>
  /** 当前进度，给长任务的查询用 */
  progress(text: string): void
  signal: AbortSignal
  log(...a: unknown[]): void
}
/** text 给 agent 看，data 存成 .json 时用 */
export interface Out { text: string; data: unknown }

export const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((r, j) => {
  if (signal.aborted) return j(new Error('已取消'))
  const stop = () => { clearTimeout(t); j(new Error('已取消')) }, t = setTimeout(() => { signal.removeEventListener('abort', stop); r() }, ms)
  signal.addEventListener('abort', stop, { once: true })
})
/** 被 B 站限流。继续请求只会拖得更久，还会连累用户自己使用 */
export const blocked = (e: any) => [-412, -352, -509, -799].includes(Number(e?.code ?? 0)) || /HTTP (412|429)/.test(String(e?.message ?? ''))
/** 翻页时偶尔失败就等一等再试；登录、权限、不存在这类错误重试没用 */
export async function steady<T>(c: Ctx, f: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    if (c.signal.aborted) throw new Error('已取消')
    try { return await f() } catch (e: any) {
      const code = Number(e?.code ?? 0)
      if (i >= 2 || [-101, -404, -403, -400, 12002, 12009, 62002, 62004, 62012].includes(code)) throw e
      if (blocked(e)) { if (i) throw e; c.progress('B 站限流了，等 20 秒再试'); await sleep(20e3, c.signal) } else await sleep(800 * (i + 1) ** 2, c.signal)
    }
  }
}

const two = (n: number) => String(n).padStart(2, '0')
/** 本机时区的 2026-12-24 08:13 */
export const when = (sec: number) => { if (!sec) return ''; const d = new Date(sec * 1000); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}` }
export const clock = (sec: number) => { const s = Math.floor(sec), h = Math.floor(s / 3600); return (h ? h + ':' + two(Math.floor(s / 60) % 60) : two(Math.floor(s / 60))) + ':' + two(s % 60) }
export const zone = () => { const m = -new Date().getTimezoneOffset(); return `时间为本机时区 UTC${m < 0 ? '-' : '+'}${Math.floor(Math.abs(m) / 60)}${m % 60 ? ':' + two(Math.abs(m) % 60) : ''}` }
/** "24h"、"7d"、"2026-12-20"、"2026-12-20 08:00" → 秒；空为 0 */
export function since(s: string | undefined, now = Date.now()): number {
  if (!s) return 0
  const m = /^(\d+(?:\.\d+)?)\s*([hd])$/i.exec(s.trim())
  if (m) return Math.floor(now / 1000 - Number(m[1]) * (m[2].toLowerCase() === 'h' ? 3600 : 86400))
  const t = Date.parse(/^\d{4}-\d{1,2}-\d{1,2}$/.test(s.trim()) ? s.trim() + ' 00:00' : s)
  if (Number.isNaN(t)) throw new Error(`看不懂时间 "${s}"，可以写 24h、7d 或 2026-12-20`)
  return Math.floor(t / 1000)
}
export const oneLine = (s: unknown) => String(s ?? '').replace(/\s*\n\s*/g, ' ⏎ ').trim()

// ---------- 认目标 ----------
export type Target =
  | { kind: 'video'; bvid: string; aid: number; p?: number }
  | { kind: 'ep'; id: number } | { kind: 'ss'; id: number }
  | { kind: 'dynamic'; id: string } | { kind: 'article'; id: number }
/** BV 号、av 号、ep/ss、动态 id、cv 号，或它们的网址。b23.tv 短链要先展开 */
export function parseTarget(raw: string): Target | null {
  const s = raw.trim()
  let m = /(?:^|[^0-9A-Za-z])(BV1[0-9A-Za-z]{9})(?![0-9A-Za-z])/.exec(s) ?? /^(BV1[0-9A-Za-z]{9})$/.exec(s)
  const p = Number(/[?&]p=(\d+)/.exec(s)?.[1]) || undefined
  if (m) return { kind: 'video', bvid: m[1], aid: bv2av(m[1]), p }
  if ((m = /(?:t\.bilibili\.com|bilibili\.com\/(?:opus|dynamic))\/(\d{6,})/.exec(s) ?? /^(\d{17,20})$/.exec(s))) return { kind: 'dynamic', id: m[1] }
  if ((m = /(?:^|\/)cv(\d+)/i.exec(s) ?? /read\/mobile\/(\d+)/.exec(s))) return { kind: 'article', id: Number(m[1]) }
  if ((m = /(?:^|\/)(ep|ss)(\d+)/i.exec(s))) return { kind: m[1].toLowerCase() as 'ep' | 'ss', id: Number(m[2]) }
  if ((m = /(?:^|\/)av(\d+)/i.exec(s))) return { kind: 'video', bvid: av2bv(m[1]), aid: Number(m[1]), p }
  return null
}
export async function target(raw: string): Promise<Target> {
  let s = raw.trim()
  const link = /https?:\/\/(?:b23\.tv|bili2233\.cn)\/[\w-]+/.exec(s)
  if (link) {
    const r = await fetch(link[0].replace(/^http:/, 'https:'), { redirect: 'manual', signal: AbortSignal.timeout(10000) })
    const to = r.headers.get('location')
    if (!to) throw new Error('短链接打不开：' + link[0])
    s = to
  }
  const t = parseTarget(s)
  if (!t) throw new Error(`认不出 "${raw}"。可以给 BV 号、av 号、ep/ss 号、动态 id、cv 号或对应网址`)
  return t
}

// ---------- 视频信息 ----------
export interface Part { n: number; aid: number; bvid: string; cid: number; title: string; duration: number; ep?: number; season?: number }
export interface Info {
  bvid: string; aid: number; title: string; desc: string; url: string; cover: string; owner: { mid: number; name: string }
  published: number; duration: number; stat: Record<string, number>; tags: string[]; parts: Part[]
  /** 网址里带了 ?p= 或给的是单集时，默认只要这一个 */ want?: number
  series?: { title: string; videos: { bvid: string; title: string }[] }
  season?: number
}
export async function info(c: Ctx, raw: string, tags = false): Promise<Info> {
  const t = await target(raw)
  if (t.kind === 'ep' || t.kind === 'ss') {
    const d = await steady(c, () => c.api(A + '/pgc/view/web/season', t.kind === 'ep' ? { ep_id: t.id } : { season_id: t.id }))
    const all = [...(d.episodes ?? []), ...(d.section ?? []).flatMap((x: any) => x.episodes ?? [])]
    const parts: Part[] = all.map((e: any, i: number) => ({ n: i + 1, aid: e.aid, bvid: e.bvid, cid: e.cid, title: [/^\d+$/.test(e.title) ? `第${e.title}话` : e.title, e.long_title].filter(Boolean).join(' '), duration: Math.round((e.duration ?? 0) / 1000), ep: e.ep_id ?? e.id, season: d.season_id }))
    const at = t.kind === 'ep' ? parts.find((p) => p.ep === t.id) : parts[0]
    if (!at) throw new Error('这部番剧没有可看的剧集')
    return { bvid: at.bvid, aid: at.aid, title: d.title, desc: d.evaluate ?? '', url: `https://www.bilibili.com/bangumi/play/${t.kind}${t.id}`, cover: String(d.cover ?? '').replace(/^http:/, 'https:'), owner: { mid: d.up_info?.mid ?? 0, name: d.up_info?.uname ?? '' }, published: Math.floor(Date.parse((d.publish?.pub_time ?? '').replace(' ', 'T') + '+08:00') / 1000) || 0, duration: at.duration, stat: { view: d.stat?.views ?? 0, reply: d.stat?.reply ?? 0, danmaku: d.stat?.danmakus ?? 0, like: d.stat?.likes ?? 0 }, tags: d.styles ?? [], parts, want: at.n, season: d.season_id }
  }
  if (t.kind !== 'video') throw new Error(`"${raw}" 不是视频`)
  const [d, tg] = await Promise.all([steady(c, () => c.api(A + '/x/web-interface/view', { bvid: t.bvid })), tags ? c.api<any[]>(A + '/x/tag/archive/tags', { bvid: t.bvid }).catch(() => []) : []])
  const st = d.stat ?? {}, eps = (d.ugc_season?.sections ?? []).flatMap((x: any) => x.episodes ?? [])
  return {
    bvid: d.bvid, aid: d.aid, title: d.title, desc: d.desc_v2?.map((x: any) => (x.type === 2 ? '@' : '') + x.raw_text).join('') || d.desc || '', url: `https://www.bilibili.com/video/${d.bvid}`, cover: String(d.pic ?? '').replace(/^http:/, 'https:'),
    owner: { mid: d.owner?.mid, name: d.owner?.name }, published: d.pubdate, duration: d.duration,
    stat: { view: st.view, danmaku: st.danmaku, reply: st.reply, like: st.like, coin: st.coin, favorite: st.favorite, share: st.share }, tags: (tg ?? []).map((x: any) => x.tag_name),
    parts: (d.pages ?? []).map((p: any) => ({ n: p.page, aid: d.aid, bvid: d.bvid, cid: p.cid, title: p.part, duration: p.duration })), want: t.p,
    series: d.ugc_season ? { title: d.ugc_season.title, videos: eps.map((e: any) => ({ bvid: e.bvid, title: e.title })) } : undefined,
  }
}
/** "all"、"1,3-5"；不写时取网址指定的那一个，否则第一个 */
export function choose(i: Pick<Info, 'parts' | 'want'>, parts?: string): Part[] {
  if (!i.parts.length) throw new Error('没有可用的分P')
  if (!parts) return [i.parts.find((p) => p.n === i.want) ?? i.parts[0]]
  if (/^(all|全部)$/i.test(parts.trim())) return i.parts
  const want = new Set<number>()
  for (const x of parts.split(/[,，\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(x)
    if (!m) throw new Error(`parts 写法不对："${parts}"，应为 all 或 1,3-5`)
    for (let n = Number(m[1]); n <= Math.min(Number(m[2] ?? m[1]), 10000); n++) want.add(n)
  }
  const got = i.parts.filter((p) => want.has(p.n))
  if (!got.length) throw new Error(`没有这些分P，一共 ${i.parts.length} 个`)
  return got
}
export const moreParts = (i: Info, got: Part[]) => (i.parts.length > got.length ? `（共 ${i.parts.length} 个分P，这里只取了 ${got.length === 1 ? 'P' + got[0].n : got.length + ' 个'}；全部要用 parts="all"）` : '')
/** 能当文件名的标题 */
export const fileName = (s: string, max = 100) => ([...s.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\s+/g, ' ')].slice(0, max).join('').replace(/^[. ]+|[. ]+$/g, '') || '未命名').replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, '_$1')
export const partName = (i: Info, p: Part) => fileName(i.title) + (i.parts.length > 1 ? ` P${p.n}${p.title && p.title !== i.title ? ' ' + fileName(p.title, 50) : ''}` : '') + ` [${p.ep ? 'ep' + p.ep : p.bvid}]`
export const vipHint = (e: any): string => {
  const code = Number(e?.code ?? 0), m = String(e?.message ?? e)
  if (code === -101) return 'Cilicili 没有登录或登录已过期，请让用户打开 Cilicili 扫码登录'
  if (blocked(e)) return 'B 站暂时拦下了请求（太频繁），过几分钟再试'
  if (code === -404 || code === 62002) return '不存在，或已被删除、设为不公开'
  if (code === 12002) return '评论区已关闭'
  return m
}
