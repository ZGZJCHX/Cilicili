/** 番剧影视的类型和纯函数（不碰界面，可单测）。字段见 docs/api/pgc.md */
export interface Badge { text: string; bg_color?: string }
export interface Episode {
  ep_id: number; id: number; aid: number; bvid: string; cid: number
  title: string; long_title: string; show_title?: string; cover: string
  /** 毫秒 */
  duration?: number
  badge?: string; badge_info?: Badge; status?: number; section_type?: number
  rights?: { area_limit?: number }
}
export interface Progress { last_ep_id: number; last_ep_index: string; last_time: number }
export interface UserStatus { login?: number; follow: number; follow_status: number; pay: number; area_limit?: number; progress?: Progress; vip_info?: { status: number } }
export interface Season {
  season_id: number; media_id: number; type: number; status: number
  title: string; season_title: string; evaluate: string; cover: string
  areas?: { name: string }[]; styles?: string[]; actors?: string; staff?: string
  rating?: { score: number; count: number }
  publish?: { is_finish: number; is_started: number; pub_time_show: string }
  new_ep?: { desc: string }
  stat?: { views: number; danmakus: number; favorites: number; follow_text?: string }
  episodes?: Episode[]
  section?: { id: number; title: string; type: number; episodes: Episode[] }[]
  seasons?: { season_id: number; season_title: string; cover: string; badge?: string; new_ep?: { index_show?: string } }[]
  up_info?: { mid: number }
  user_status: UserStatus
}
export interface Group { title: string; episodes: Episode[] }

export const epId = (e: Episode) => e.ep_id || e.id
export const isTrailer = (e: Episode) => e.badge === '预告'

/** 正片和附加内容分开。混在正片末尾的预告挪到附加内容里 */
export function split(s: Pick<Season, 'episodes' | 'section'>): { main: Episode[]; extra: Group[] } {
  const all = s.episodes ?? []
  const main = all.filter((e) => !isTrailer(e))
  const extra: Group[] = []
  const trail = all.filter(isTrailer)
  const seen = new Set(all.map(epId))
  for (const g of s.section ?? []) {
    const eps = (g.episodes ?? []).filter((e) => !seen.has(epId(e)))
    eps.forEach((e) => seen.add(epId(e)))
    if (eps.length) extra.push({ title: g.title, episodes: eps })
  }
  if (trail.length) {
    const t = extra.find((g) => g.title === '预告')
    if (t) t.episodes = [...trail, ...t.episodes]; else extra.unshift({ title: '预告', episodes: trail })
  }
  return { main, extra }
}
/** 没指定集时：上次看到的 → 第一集正片 → 任何一集 */
export function pickEpisode(s: Season, wanted: number | undefined, us: UserStatus): Episode | undefined {
  const { main, extra } = split(s)
  const all = [...main, ...extra.flatMap((g) => g.episodes)]
  const by = (id?: number) => (id ? all.find((e) => epId(e) === id) : undefined)
  if (by(wanted)) return by(wanted)
  const last = by(us.progress?.last_ep_id)
  // 上次看的是某一话的预告：回到它前面最新的正片，别让人打开就是预告
  if (last && isTrailer(last) && main.length) {
    const n = parseFloat(last.title)
    return (n ? main.findLast((e) => parseFloat(e.title) < n) : undefined) ?? main[0]
  }
  return last ?? all[0]
}
/** 当前集所在列表里的前后一集；地区受限的跳过 */
export function neighbor(s: Season, id: number, step: 1 | -1): Episode | undefined {
  const { main, extra } = split(s)
  const list = [main, ...extra.map((g) => g.episodes)].find((l) => l.some((e) => epId(e) === id))
  if (!list) return
  for (let i = list.findIndex((e) => epId(e) === id) + step; list[i]; i += step) if (!list[i].rights?.area_limit) return list[i]
}
/** "1" → 第1话；"正片" 这种原样 */
export function epName(e: Episode, type: number): string {
  if (/^\d+(\.\d+)?$/.test(e.title)) return `第${e.title}${type === 1 || type === 4 ? '话' : '集'}`
  return e.title || e.show_title || ''
}
export function epTag(e: Episode): { text: string; kind: 'vip' | 'pay' | 'plain' } | null {
  if (e.rights?.area_limit) return { text: '受限', kind: 'plain' }
  if (e.badge === '会员' || e.status === 13) return { text: '会员', kind: 'vip' }
  if (e.badge === '付费' || e.status === 8) return { text: '付费', kind: 'pay' }
  return e.badge ? { text: e.badge, kind: 'plain' } : null
}
/** "角色：声优\n…" → 行 */
export function castLines(text: string | undefined): { role: string; name: string }[] {
  return (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = /^([^：:]{1,30})[：:]\s*(.+)$/.exec(l)
    return m ? { role: m[1], name: m[2] } : { role: '', name: l }
  })
}
/** 多数集有像样的集名就用列表，只有数字才用方格 */
export const hasNames = (list: Episode[]) => list.length < 2 || list.filter((e) => { const n = e.long_title?.trim(); return n && !/^第?\s*[\d.]+\s*[话集]?$/.test(n) }).length * 2 > list.length
/** 选集上方那行：更新到哪、看到哪 */
export function progressLine(s: Season, us: UserStatus): { updated: string; seen: string } {
  const { main, extra } = split(s)
  const unit = s.type === 1 || s.type === 4 ? '话' : '集'
  let updated = ''
  if (main.length > 1) {
    const n = main.findLast((e) => /^\d+(\.\d+)?$/.test(e.title))?.title
    const when = s.new_ep?.desc?.match(/(每.*更新)/)?.[1]
    updated = s.publish?.is_finish ? `全 ${main.length} ${unit}，已完结` : [n ? `更新到第 ${n} ${unit}` : `已更新 ${main.length} ${unit}`, when].filter(Boolean).join('，')
  }
  const p = us.progress
  const ep = p && [...main, ...extra.flatMap((g) => g.episodes)].find((e) => epId(e) === p.last_ep_id)
  const name = ep ? epName(ep, s.type) : p?.last_ep_index ? (/^[\d.]+$/.test(p.last_ep_index) ? `第${p.last_ep_index}${unit}` : p.last_ep_index) : ''
  return { updated, seen: name && name !== '正片' ? `看到${name.replace(/^第([\d.]+)/, '第 $1 ')}${ep && isTrailer(ep) ? '预告' : ''}` : '' }
}
/** 长篇里找某一集：纯数字按集数，其余按集名 */
export function findEpisodes(list: Episode[], q: string): Episode[] {
  const k = q.trim().replace(/^第\s*(.+?)\s*[话集]$/, '$1').toLowerCase()
  if (!k) return list
  const exact = list.filter((e) => e.title.toLowerCase() === k)
  return [...exact, ...list.filter((e) => !exact.includes(e) && e.long_title?.toLowerCase().includes(k))]
}
/** 长篇分段："1-50"、"51-100" */
export function ranges(list: Episode[], size = 50): { label: string; from: number }[] {
  const num = (e: Episode, i: number) => (/^\d+$/.test(e.title) ? e.title : String(i + 1))
  const out: { label: string; from: number }[] = []
  for (let i = 0; i < list.length; i += size) {
    const j = Math.min(list.length, i + size) - 1
    out.push({ from: i, label: i === j ? num(list[i], i) : `${num(list[i], i)}-${num(list[j], j)}` })
  }
  return out
}
