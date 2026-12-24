/** 推荐流的纯函数部分：签名、卡片解析、过滤规则。
 *  App 接口参数、签名和字段映射参考 Bilibili-Gate（MIT，Copyright (c) Magicdawn）。 */
import { createHash } from 'node:crypto'
import type { VideoItem } from '@/lib/types'
import { av2bv } from '@/lib/bvid'

// ---------- 契约（界面用 import type 取） ----------
export interface FeedCard extends VideoItem {
  aid: number
  followed: boolean
  /** undefined = 未知 */
  like?: number
  /** 发布至今小时数，undefined = 未知 */
  ageH?: number
  /** 话题、分区和全部标签 */
  tags: string[]
}
export interface FeedFilter {
  minView: number
  /** 低于这个播放量不推荐 */
  qualityMinView: number
  /** 发布超过一天后的最低播放量 */
  qualityMinViewAfter24h: number
  /** 点赞 / 播放，0..1 */
  qualityMinLikeRatio: number
  /** 子串匹配话题、分区和标签 */
  blockTags: string[]
  /** 同时匹配标题的标签 */
  blockTagsInTitle: string[]
  blockTitleWords: string[]
  blockUps: { mid: number; name: string }[]
  /** 单独隐藏的视频 */
  hideVideos: string[]
}
export interface FeedStatus { source: 'app' | 'web'; auth: 'ok' | 'none' | 'expired'; /** App 接口暂停到这个毫秒时间，0 = 正常 */ pausedUntil: number }
export interface FeedPage { items: FeedCard[]; status: FeedStatus }
export interface BlockRequest { tags?: string[]; words?: string[]; ups?: { mid: number; name: string }[]; videos?: string[] }
export interface VideoTags { tags: { name: string; kind: 'tag' | 'zone' }[]; owner: { mid: number; name: string } | null }

export const DEFAULT_FILTER: FeedFilter = {
  minView: 0, qualityMinView: 3000, qualityMinViewAfter24h: 5000, qualityMinLikeRatio: 0.02,
  blockTags: [],
  blockTagsInTitle: [],
  blockTitleWords: [],
  blockUps: [], hideVideos: [],
}

// ---------- 签名 ----------
const TV = { appkey: '4409e2ce8ffd12b8', appsec: '59b43e04ad6965f34319062b478f83dd' }
export function signed(params: Record<string, string | number>): URLSearchParams {
  const q = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), appkey: TV.appkey })
  q.sort()
  q.set('sign', createHash('md5').update(q.toString() + TV.appsec).digest('hex'))
  return q
}
export const appFeedParams = (accessKey: string, idx: number) => signed({
  access_key: accessKey, actionKey: 'appkey', platform: 'android', mobi_app: 'android', device: 'phone', build: 8130300, c_locale: 'zh-Hans_CN', s_locale: 'zh-Hans_CN', idx,
})

// ---------- 解析 ----------
/** "55.1万" → 551000；认不出来返回 undefined */
export function parseCount(t: unknown): number | undefined {
  const s = String(t ?? '').trim()
  if (s === '-') return 0
  const m = /^(\d+(?:\.\d+)?)(万|亿)?$/.exec(s)
  return m ? Math.round(Number(m[1]) * (m[2] === '万' ? 1e4 : m[2] === '亿' ? 1e8 : 1)) : undefined
}
const seconds = (t: unknown) => (/^\d+(:\d+){1,2}$/.test(String(t ?? '')) ? String(t).split(':').reduce((a, x) => a * 60 + Number(x), 0) : 0)
/** "3小时前" / "昨天" / "12-01" → 小时数 */
export function ageHours(t: string, now = new Date()): number | undefined {
  let m
  if (t.includes('刚刚')) return 0
  if ((m = /(\d+)\s*(分钟|小时|天|周|星期|个?月)前/.exec(t))) return Number(m[1]) * ({ 分钟: 1 / 60, 小时: 1, 天: 24, 周: 168, 星期: 168 }[m[2]] ?? 720)
  if (t.includes('昨天')) return 36
  if (t.includes('前天')) return 60
  if ((m = /^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})/.exec(t))) {
    const d = new Date(m[1] ? Number(m[1]) : now.getFullYear(), Number(m[2]) - 1, Number(m[3]))
    if (!m[1] && d > now) d.setFullYear(d.getFullYear() - 1)
    return (now.getTime() - d.getTime()) / 3600e3
  }
  return undefined
}
const https = (u: unknown) => String(u ?? '').replace(/^(http:)?\/\//, 'https://')

/** App 卡片 → 统一卡片；广告、直播、番剧、充电专属返回 null */
export function fromApp(c: any): FeedCard | null {
  if (c?.goto !== 'av' || (c.card_goto && !/^(inline_)?av(_v\d+)?$/.test(c.card_goto)) || !c.player_args) return null
  // 安卓的自然卡片也带 ad_info 占位，有素材的才是广告
  if (c.ad_info && (c.ad_info.creative_id || c.ad_info.creative_content || !('is_ad_loc' in c.ad_info))) return null
  const aid = Number(c.player_args.aid || c.args?.aid || c.param)
  if (!Number.isSafeInteger(aid) || aid <= 0) return null
  const stat = (icon: number) => { for (const n of [1, 2, 3]) if (c['cover_left_icon_' + n] === icon) { const v = parseCount(c['cover_left_text_' + n]); if (v !== undefined) return v } }
  const [name, date = ''] = String(c.desc ?? '').split(/\s*·\s*(?=[^·]*$)/)
  const reason = String(c.bottom_rcmd_reason || c.top_rcmd_reason || c.rcmd_reason || c.rcmd_reason_style?.text || '')
  const followed = reason === '已关注' || reason === '新关注'
  return {
    aid, bvid: c.bvid || av2bv(aid), cid: Number(c.player_args.cid) || undefined, title: String(c.title ?? ''), cover: https(c.cover),
    duration: Number(c.player_args.duration) || seconds(c.cover_right_text),
    author: { mid: Number(c.args?.up_id) || 0, name: c.args?.up_name || c.desc_button?.text || name },
    view: stat(1), like: stat(2), danmaku: stat(3), ageH: ageHours(date), followed, reason: (followed ? '已关注' : reason) || undefined,
    tags: c.args?.tname ? [String(c.args.tname)] : [],
  }
}
/** 网页推荐条目 → 统一卡片 */
export function fromWeb(i: any): FeedCard | null {
  if (i?.goto !== 'av' || i.business_info || !i.bvid || !i.owner) return null
  const followed = i.is_followed === 1
  return {
    aid: i.id, bvid: i.bvid, cid: i.cid || undefined, title: i.title, cover: https(i.pic), duration: i.duration, author: { mid: i.owner.mid, name: i.owner.name, face: i.owner.face },
    view: i.stat?.view, like: i.stat?.like, danmaku: i.stat?.danmaku, pubdate: i.pubdate, ageH: i.pubdate ? (Date.now() / 1000 - i.pubdate) / 3600 : undefined,
    followed, reason: followed ? '已关注' : i.rcmd_reason?.content || undefined, tags: [],
  }
}

// ---------- 过滤 ----------
export function makeFilter(f: FeedFilter) {
  const low = (a: string[]) => a.map((x) => x.trim().toLowerCase()).filter(Boolean)
  const tags = low(f.blockTags), exact = new Set(low(f.blockTagsInTitle)), words = [...new Set([...low(f.blockTitleWords), ...[...exact].filter((x) => x.length > 1)])]
  const ups = new Set(f.blockUps.map((u) => Number(u.mid))), videos = new Set(f.hideVideos)
  return {
    /** 用户明确屏蔽的，已关注也不例外 */
    blocked(c: FeedCard) {
      if (videos.has(c.bvid) || ups.has(c.author?.mid ?? 0)) return true
      if (c.tags.some((t) => { const x = t.toLowerCase(); return exact.has(x) || tags.some((b) => x.includes(b)) })) return true
      const title = c.title.toLowerCase()
      return words.some((w) => title.includes(w))
    },
    /** 质量门槛；early = 还没补数据时的预筛，发布时间未知先放行 */
    good(c: FeedCard, early = false) {
      const view = c.view ?? 0
      if (view < f.minView) return false
      if (c.followed) return true
      if (view < f.qualityMinView) return false
      if (view < f.qualityMinViewAfter24h && (c.ageH === undefined ? !early : c.ageH > 24)) return false
      return c.like === undefined || !view || c.like / view >= f.qualityMinLikeRatio
    },
  }
}
const strings = (v: unknown, d: string[]) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim()).filter(Boolean))] : d)
const number = (v: unknown, d: number, max: number) => (v === '' || v == null || !Number.isFinite(Number(v)) ? d : Math.min(max, Math.max(0, Number(v))))
/** 旧客户端存的 UP 名后面带着发布日期，顺手去掉。
 *  把旧配置、手改过的文件或界面传来的内容整理成完整配置 */
export function normalizeFilter(raw: any, base = DEFAULT_FILTER): FeedFilter {
  const r = raw ?? {}
  return {
    minView: number(r.minView, base.minView, 1e9), qualityMinView: number(r.qualityMinView, base.qualityMinView, 1e9),
    qualityMinViewAfter24h: number(r.qualityMinViewAfter24h, base.qualityMinViewAfter24h, 1e9), qualityMinLikeRatio: number(r.qualityMinLikeRatio, base.qualityMinLikeRatio, 1),
    blockTags: strings(r.blockTags, base.blockTags), blockTagsInTitle: strings(r.blockTagsInTitle, base.blockTagsInTitle), blockTitleWords: strings(r.blockTitleWords, base.blockTitleWords),
    blockUps: Array.isArray(r.blockUps) ? [...new Map<number, { mid: number; name: string }>(r.blockUps.map((u: any) => { const mid = Number(u?.mid ?? u); return [mid, { mid, name: String(u?.name ?? '').replace(/\s*·\s*(刚刚|昨天|前天|\d+\s*\S*前|(\d{4}-)?\d{1,2}-\d{1,2})$/, '') }] })).values()].filter((u) => u.mid > 0) : base.blockUps,
    hideVideos: strings(r.hideVideos, base.hideVideos).slice(-2000),
  }
}
/** 加屏蔽，返回新配置和真正新增的部分（撤销只移除新增的） */
export function addBlock(f: FeedFilter, q: BlockRequest): { filter: FeedFilter; added: Required<BlockRequest> } {
  const fresh = (a: string[] = [], old: string[]) => [...new Set(a.map((x) => String(x).trim()).filter((x) => x && !old.includes(x)))]
  const added = { tags: [...new Set([...fresh(q.tags, f.blockTags), ...fresh(q.tags, f.blockTagsInTitle)])], words: fresh(q.words, f.blockTitleWords), videos: fresh(q.videos, f.hideVideos), ups: (q.ups ?? []).filter((u) => u.mid > 0 && !f.blockUps.some((x) => x.mid === u.mid)) }
  return { added, filter: normalizeFilter({ ...f, blockTags: [...f.blockTags, ...added.tags], blockTagsInTitle: [...f.blockTagsInTitle, ...added.tags], blockTitleWords: [...f.blockTitleWords, ...added.words], blockUps: [...f.blockUps, ...added.ups], hideVideos: [...f.hideVideos, ...added.videos] }) }
}
export function removeBlock(f: FeedFilter, q: BlockRequest): FeedFilter {
  const drop = (a: string[], b: string[] = []) => { const s = new Set(b); return a.filter((x) => !s.has(x)) }
  const ups = new Set(q.ups?.map((u) => u.mid))
  return { ...f, blockTags: drop(f.blockTags, q.tags), blockTagsInTitle: drop(f.blockTagsInTitle, q.tags), blockTitleWords: drop(f.blockTitleWords, q.words), blockUps: f.blockUps.filter((u) => !ups.has(u.mid)), hideVideos: drop(f.hideVideos, q.videos) }
}
