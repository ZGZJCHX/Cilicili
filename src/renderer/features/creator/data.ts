/** 创作中心的接口和口径换算。接口见 docs/api/creator-overview.md；比率都是万分比整数 */
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { A, M, api } from '@/lib/api'
import { count } from '@/lib/format'

const REF = { referer: M + '/' }
const D = M + '/x/web/data'
export const get = <T,>(url: string, params?: Record<string, unknown>) => api.get<T>(url, params, REF)
/** 统计数据一天才更新一次，十分钟内不重复请求 */
const daily = 10 * 60e3

// ---------- 指标 ----------
export type Metric = 'play' | 'visitor' | 'fan' | 'like' | 'fav' | 'coin' | 'comment' | 'dm' | 'share'
export const METRICS: { key: Metric; name: string }[] = [
  { key: 'play', name: '播放' }, { key: 'visitor', name: '空间访客' }, { key: 'fan', name: '净增粉丝' },
  { key: 'like', name: '点赞' }, { key: 'fav', name: '收藏' }, { key: 'coin', name: '投币' },
  { key: 'comment', name: '评论' }, { key: 'dm', name: '弹幕' }, { key: 'share', name: '分享' },
]
export const nameOf = (m: Metric) => METRICS.find((x) => x.key === m)!.name
export interface Point { date_key: number; total_inc?: number; sub_total_inc?: number }

// ---------- 首页 ----------
export interface HomeOverview {
  log_date: number
  recent_archive: null | { aid: number; bvid: string; title: string; cover: string; state: number; state_desc: string; stat: { play: number; danmu: number; like: number; reply: number }; ctr: string; bounce_3s: string; interact: string }
  video: null | { metrics: { key: string; name: string; total: number; incr: number }[] }
}
export const useHome = () => useQuery({ queryKey: ['creator', 'home'], staleTime: 60e3, queryFn: async () => {
  const d = await get<{ is_up: boolean; modules: { type: number; code: number; message: string; data: any }[] | null }>(M + '/x/web/index/v2/home')
  const m = d.modules?.find((x) => x.type === 1)
  if (m && m.code !== 0) throw new Error(m.message || '数据概览暂时取不到')
  return { isUp: d.is_up, ...(m?.data as Partial<HomeOverview> | undefined) }
} })

// ---------- 全部稿件 ----------
export type StatNum = Record<Metric, number> & Record<`${Metric}_last`, number> & { log_date: number }
const GROUPS: Metric[][] = [['play', 'visitor', 'fan'], ['like', 'fav', 'coin'], ['comment', 'dm', 'share']]
export const useNum = (period: number) => useQuery({ queryKey: ['creator', 'num', period], staleTime: daily, placeholderData: keepPreviousData, queryFn: async () => {
  // 每个 tab 只返回自己那三项，其余是 0
  const r = await Promise.all(GROUPS.map((_, tab) => get<StatNum>(D + '/v2/overview/stat/num', { period, tab })))
  const out = { log_date: r[0].log_date } as StatNum
  GROUPS.forEach((g, i) => g.forEach((k) => { out[k] = r[i][k]; out[`${k}_last`] = r[i][`${k}_last`] }))
  return out
} })
export interface DayRank { date_key: number; arc_ranks: { title: string; daily: number; bvid: string }[] | null }
/** 近 90 天、全部指标一次取回，时间段在本地切 */
export const useGraph = () => useQuery({ queryKey: ['creator', 'graph'], staleTime: daily, queryFn: () => get<{ data_tendency: Partial<Record<Metric, Point[]>>; tendency_rank: DayRank[] | null }>(D + '/v2/overview/stat/graph', { period: 2, type: METRICS.map((m) => m.key).join(',') }) })
export interface Compare { [k: string]: number }
export const useCompare = () => useQuery({ queryKey: ['creator', 'compare'], staleTime: daily, queryFn: () => get<Compare>(D + '/v2/overview/compare') })
export interface PlayFrom { new_pc: number; new_mobile: number; new_h5: number; new_ott: number; new_others: number }
export interface ArcInc { aid: number; bvid: string; title: string; cover: string; incr: number }
export const useSource = () => useQuery({ queryKey: ['creator', 'source'], staleTime: daily, queryFn: () => get<{ play_proportion: PlayFrom; audience_proportion: { fans: number; guest: number } }>(D + '/v2/overview/source') })
const SURVEY: Partial<Record<Metric, number>> = { play: 1, dm: 2, comment: 3, share: 4, coin: 5, fav: 6, like: 8 }
/** 昨天各稿件带来的增量；访客和粉丝没有这个维度 */
export const useSurvey = (m: Metric) => useQuery({ queryKey: ['creator', 'survey', m], staleTime: daily, enabled: !!SURVEY[m], placeholderData: keepPreviousData, queryFn: async () => Object.values(await get<Record<string, { total_inc: number; arc_inc: ArcInc[] | null }>>(D + '/survey', { type: SURVEY[m] }) ?? {})[0] ?? { total_inc: 0, arc_inc: [] } })
export const hasSurvey = (m: Metric) => !!SURVEY[m]

// ---------- 单个稿件 ----------
export interface ArcItem { aid: number; bvid: string; title: string; cover: string; pubtime: number; duration: number; is_only_self: boolean; stat: any; real_stat?: any }
export const getArchives = (pn: number, order: number) => get<{ list: ArcItem[] | null; pager: { pn: number; ps: number; total: number } }>(D + '/archive/index', { pn, ps: 20, scene: 'archive_compare', order })
export const useFirstArchives = () => useQuery({ queryKey: ['creator', 'archives', 'first'], staleTime: 5 * 60e3, queryFn: () => getArchives(1, 0) })
/** real_stat 更新，但数字有时是字符串 */
export const arcStat = (a: ArcItem, k: string) => Number(a.real_stat?.[k] ?? a.stat?.[k] ?? 0) || 0

export interface ArcView { aid: number; bvid: string; title: string; cover: string; state: number; limit_state: boolean; limit_reason: string; pubtime: number; duration: number; view: number; is_only_self: boolean; videos: { cid: number; index: number; title: string; duration: number }[] | null }
const arc = <T,>(key: string, path: string, bvid: string | undefined, extra?: Record<string, unknown>) => ({ queryKey: ['creator', 'arc', key, bvid], enabled: !!bvid, staleTime: 5 * 60e3, queryFn: () => get<T>(D + path, { bvid, ...extra }) })
export const useArcView = (b?: string) => useQuery(arc<ArcView>('view', '/v3/archive/view', b))
export interface Ages { age_one: number; age_two: number; age_three: number; age_four: number }
export interface ArcOverview {
  stat: { play: number; like: number; dm: number; comment: number; share: number; fav: number; coin: number; fan: number; unfollow: number }
  play_proportion?: PlayFrom; audience_proportion?: { fans: number; guest: number }; gender?: { male: number; female: number }
  viewer_age?: Ages; viewer_area?: { location: string; count: number }[] | null; viewer_ty?: { tag_name: string; count: number }[] | null
}
export const useArcOverview = (b?: string) => useQuery(arc<ArcOverview>('overview', '/archive_diagnose/overview', b))
export const usePlayAnalyze = (b?: string) => useQuery(arc<{ guest_interact: Record<string, number> | null }>('analyze', '/archive_diagnose/play_analyze', b))
export type ArcMetric = Exclude<Metric, 'visitor' | 'fan'>
export const ARC_METRICS: ArcMetric[] = ['play', 'like', 'comment', 'dm', 'fav', 'coin', 'share']
export interface ArcTrend { data_tendency: Record<string, Point[]> | null; last_30_day_data_tendency: Record<string, Point[]> | null; hour_data_tendency: Record<string, Point[]> | null; log_date: number }
export const useArcTrend = (b?: string) => useQuery(arc<ArcTrend>('trend', '/archive_diagnose/trend', b, { type: ARC_METRICS.join(',') }))
export interface Quit { duration_key: number; num: number }
export interface AnalyzeGraph { viewer_quit: Quit[] | null; peer_viewer_quit: Quit[] | null; quit_info: null | { avg_play_progress: number; full_play_ratio: number; full_play_ratio_medium: number; pass_peer: number }; duration_info: null | { quit_duration: number; peer_quit_duration: number } }
export const useQuit = (cid?: number) => useQuery({ queryKey: ['creator', 'quit', cid], enabled: !!cid, staleTime: daily, queryFn: () => get<AnalyzeGraph>(D + '/v2/archive/analyze/graph', { cid }) })
export interface Shots { img_x_len: number; img_y_len: number; img_x_size: number; img_y_size: number; image: string[] | null; index: number[] | null }
export const useShots = (bvid: string, cid?: number) => useQuery({ queryKey: ['creator', 'shots', cid], enabled: !!cid, staleTime: Infinity, queryFn: () => api.get<Shots>(A + '/x/player/videoshot', { bvid, cid, index: 1 }) })
export interface ArcCompare { list: { bvid: string; title: string; pubtime: number; stat: Record<string, number>; hour_stat: Record<string, number> | null }[] | null }
export const useArcCompare = (b?: string) => useQuery(arc<ArcCompare>('compare', '/archive_diagnose/compare', b, { size: 10 }))
/** 实时播放，跟接口要求的节奏轮询；页面不在前台时自动停 */
export const useRealtime = (v?: { aid: number; bvid: string }) => useQuery({ queryKey: ['creator', 'realtime', v?.bvid], enabled: !!v, staleTime: 5e3, refetchInterval: (q) => Math.max(10e3, q.state.data?.interval ?? 10e3), queryFn: () => get<{ play: number; interval: number }>(D + '/real_time_play_num', { aid: v!.aid, bvid: v!.bvid }) }).data?.play

// ---------- 粉丝 ----------
export type FanKind = 'total' | 'follow' | 'unfollow' | 'active'
export type FansNum = Record<`${FanKind}_num` | `chain_${FanKind}_num`, number> & { log_date: number }
export const useFansNum = (period: number) => useQuery({ queryKey: ['creator', 'fansnum', period], staleTime: daily, placeholderData: keepPreviousData, queryFn: () => get<FansNum>(D + '/v3/fans/stat/num', { period }) })
export interface FansGraph { list: { date: number; fans_total_inc: number; arc_list: { title: string; bvid: string }[] | null }[] | null }
export const fansGraph = (period: number, type: FanKind) => ({ queryKey: ['creator', 'fansgraph', Math.max(0, period), type], staleTime: daily, queryFn: () => get<FansGraph>(D + '/v3/fans/stat/graph', { period: Math.max(0, period), type }) })
export const useFansGraph = (period: number, type: FanKind) => useQuery({ ...fansGraph(period, type), placeholderData: keepPreviousData })
export interface Hour { hour_key: number; total_inc: number }
export interface Portrayal { fans_age?: Ages; fans_gender?: { male: number; female: number }; fans_activity?: Hour[] | null; peer_fans_activity?: Hour[] | null; viewer_ty?: { tag_name: string; count: number }[] | null; viewer_area?: { location: string; count: number }[] | null }
export const usePortrayal = (type: 'total' | 'follow' | 'unfollow') => useQuery({ queryKey: ['creator', 'portrayal', type], staleTime: daily, placeholderData: keepPreviousData, queryFn: () => get<Portrayal>(D + '/v3/fans/stat/portrayal', { type }) })
export const useFansSource = () => useQuery({ queryKey: ['creator', 'fanssource'], staleTime: daily, queryFn: () => get<Record<string, number>>(D + '/v2/fans/stat/source') })
export interface FanUser { mid: number; uname: string; photo: string }
export const useFansRank = () => useQuery({ queryKey: ['creator', 'fansrank'], staleTime: daily, queryFn: () => get<Record<'video_play' | 'video_act' | 'dynamic_act', FanUser[] | null>>(D + '/fan/rank', { type: 2 }) })

// ---------- 稿件审核、评论 ----------
interface Audit { Archive: { aid: number; bvid: string; title: string; cover: string; state: number; state_desc: string; reject_reason: string; modify_advise: string } }
export const useAudits = () => useQuery({ queryKey: ['creator', 'audits'], staleTime: 60e3, queryFn: async () => {
  const one = (status: string) => get<{ class: { pubed: number; not_pubed: number; is_pubing: number }; arc_audits: Audit[] | null }>(M + '/x/web/archives', { status, pn: 1, ps: 5 })
  const [bad, busy] = await Promise.all([one('not_pubed'), one('is_pubing')])
  return { bad: (bad.arc_audits ?? []).map((x) => x.Archive), busy: (busy.arc_audits ?? []).map((x) => x.Archive), n: bad.class }
} })
export interface UpReply {
  rpid: number; oid: number; type: number; mid: number; root: number; parent: number; ctime: number; like: number; action: number
  member: { uname: string; avatar: string }
  content: { message: string; emote?: Record<string, { url: string }>; pictures?: { img_src: string }[] }
  title: string; bvid: string
  reply_control: { is_garbage?: boolean } | null; parent_info?: { mid?: number; content?: { message?: string } } | null
}
export const useReplies = () => useQuery({ queryKey: ['creator', 'replies'], staleTime: 30e3, refetchInterval: 3 * 60e3, queryFn: async () => {
  const page = (pn: number) => get<{ list: UpReply[] | null; page: { total: number } }>(A + '/x/v2/reply/up/fulllist', { order: 1, type: 1, pn, ps: 20 })
  const a = await page(1), b = a.page.total > 20 ? await page(2) : null
  return [...(a.list ?? []), ...(b?.list ?? [])]
} })
/** 还没回过的评论：列表按时间倒序，我的回复一定排在被回复那条之前，所以同一批里就能判断 */
export function pending(list: UpReply[], me: number): UpReply[] {
  const done = new Set(list.filter((r) => r.mid === me).map((r) => r.parent))
  const seen = new Set<number>()
  return list.filter((r) => { if (r.mid === me || done.has(r.rpid) || r.reply_control?.is_garbage || seen.has(r.rpid)) return false; seen.add(r.rpid); return true })
}

/** 评论列表不带表情图，用评论框的表情面板补（和 Editor 共用缓存） */
export const useEmotes = () => useQuery({ queryKey: ['reply-emotes'], staleTime: 30 * 60e3, queryFn: () => api.get<{ packages: { type: number; emote: { text: string; url: string }[] | null }[] }>(A + '/x/emote/user/panel/web', { business: 'reply' }), select: (d) => new Map(d.packages.filter((p) => p.type !== 4).flatMap((p) => (p.emote ?? []).map((e) => [e.text, e.url] as const))) }).data

// ---------- 换算 ----------
/** 创作中心里十万以内都写成 8,523，更大的才缩写，免得同一页出现 8523 和 8,523 */
export const num = (n: number | string | undefined | null) => { const v = Number(n ?? 0); return v >= 0 && v < 1e5 ? v.toLocaleString('zh-CN') : count(n) }
/** 去掉开头连续的 0（还没投稿的日子），留一天做起点，至少留 7 天。from 是第一天有数据的日期 */
export function trimHead(pts: Point[]): { pts: Point[]; from?: number } {
  const first = pts.findIndex((p) => p.total_inc), cut = Math.min(first - 1, pts.length - 7)
  return first > 0 && cut > 0 ? { pts: pts.slice(cut), from: pts[first].date_key } : { pts }
}
/** 万分比 → 12.3% */
export const rate = (n: number | undefined | null) => (n === undefined || n === null ? '--' : (n / 100).toFixed(n < 100 && n > 0 ? 2 : 1) + '%')
/** 封标点击率的数值（tm_rate）是服务器加了随机噪声的，每次请求都不同，只有超过同类的比例可信，所以只展示它 */
export const above = (n: number | undefined) => (n ? `高于 ${Math.min(99, Math.round(n / 100))}%` : '')
/** 超过同类的比例，万分比 → "高于 89% 同类稿件"；0 当没有数据 */
export const beats = (n: number | undefined, who = '同类稿件') => (n ? `高于 ${Math.min(99, Math.round(n / 100))}% ${who}` : '')
/** 相对上期的变化。基数太小时百分比没意义，直接给差值 */
export function change(now: number, last: number): { dir: -1 | 0 | 1; text: string } {
  const d = now - last, sign = d > 0 ? '+' : '−'
  if (!d) return { dir: 0, text: '持平' }
  const abs = Math.abs(d)
  return { dir: d > 0 ? 1 : -1, text: sign + (Math.abs(last) >= 20 ? (abs / Math.abs(last) >= 10 ? Math.round((abs / Math.abs(last))) + ' 倍' : Math.round((abs / Math.abs(last)) * 100) + '%') : abs.toLocaleString('zh-CN')) }
}
/** 图上方的一句结论：这段时间多少、和前一段比、哪天最高、现在怎样。last 不传就不比 */
export function conclude(o: { span: string; name: string; now?: number; last?: number; before?: string; pts: Point[]; at?(sec: number): string; /** 图的范围和 span 不同时写明 */ scope?: string }): string {
  const at = o.at ?? day, v = o.pts.map((p) => p.total_inc).filter((x): x is number => x !== undefined)
  if (!v.length && o.now === undefined) return `${o.span}的${o.name}还没出`
  const now = o.now ?? v.reduce((a, b) => a + b, 0), out = [`${o.span}${o.name} ${now.toLocaleString('zh-CN')}`]
  if (o.last !== undefined && o.before) { const c = change(now, o.last); out.push(c.dir ? `比${o.before}${c.dir > 0 ? '多' : '少'} ${c.text.slice(1)}` : `和${o.before}持平`) }
  const hi = Math.max(0, ...v), i = o.pts.findIndex((p) => p.total_inc === hi)
  if (hi > 0 && v.length > 2) {
    out.push(`${o.scope ?? ''}${at(o.pts[i].date_key)} 最高，有 ${hi.toLocaleString('zh-CN')}`)
    const tail = v.slice(-3), avg = Math.round(tail.reduce((a, b) => a + b, 0) / 3)
    if (hi >= 20 && avg > 0 && i < o.pts.length - 4 && avg < hi / 2 && at === day) out.push(`最近三天平均每天 ${avg.toLocaleString('zh-CN')}`)
  }
  return out.join('，')
}
/** 同类流失曲线时长不同：按比例缩放到本稿时长，再在本稿的时间点上插值 */
export function alignPeer(own: Quit[], peer: Quit[], ownLen: number, peerLen: number): (number | null)[] {
  if (!peer.length || !peerLen || !ownLen) return own.map(() => null)
  const p = [{ duration_key: 0, num: 10000 }, ...peer.filter((x) => x.duration_key > 0)].map((x) => ({ t: (x.duration_key * ownLen) / peerLen, v: x.num }))
  // 同类数据的后段会一路降到负数，是无效值，从那里断开
  const bad = p.findIndex((x) => x.v <= 0)
  if (bad > 0) p.length = bad
  return own.map(({ duration_key: t }) => {
    if (bad > 0 && t > p[p.length - 1].t) return null
    const j = p.findIndex((x) => x.t >= t)
    if (j < 0) return p[p.length - 1].v
    if (j === 0) return p[0].v
    const a = p[j - 1], b = p[j]
    return Math.round(a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t || 1))
  })
}
/** 北京时间的 MM-DD / MM-DD HH:00 */
const bj = (sec: number) => new Date((sec + 8 * 3600) * 1000).toISOString()
export const day = (sec: number) => bj(sec).slice(5, 10)
export const hour = (sec: number) => bj(sec).slice(5, 13).replace('T', ' ') + ':00'
export const fullDay = (sec: number) => bj(sec).slice(0, 10)
/** 20261222 → 12-22 */
export const logDate = (n?: number) => { const t = String(n ?? ''); return t.length === 8 ? `${t.slice(4, 6)}-${t.slice(6)}` : '' }

/** 存成 Excel 能直接打开的 CSV */
export function saveCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const cell = (v: unknown) => { let t = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@]/.test(t)) t = "'" + t; return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
  const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a'); a.href = url; a.download = name.replace(/[\\/:*?"<>|]/g, '_') + '.csv'; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60e3)
}
