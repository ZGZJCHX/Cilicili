/** web-dynamic 数据的纯函数处理，不依赖界面。 */
export interface RichNode { type: string; text: string; orig_text?: string; jump_url?: string; rid?: string; emoji?: { icon_url: string; size: number; text: string } | null; pics?: any[] }
export interface Pic { url: string; width?: number; height?: number; live_url?: string; comment?: string }

export const https = (u?: string) => (!u ? '' : u.startsWith('//') ? 'https:' + u : u.replace(/^http:/, 'https:'))
export const shortType = (t?: string) => (t ?? '').replace(/^RICH_TEXT_NODE_TYPE_/, '')
/** 丢掉带货节点 */
export const cleanNodes = (nodes?: RichNode[] | null) => (nodes ?? []).filter((n) => shortType(n.type) !== 'GOODS')

/** 1 张单图，2、4 张两列，其余三列 */
export type PicLayout = 'one' | 'two' | 'three'
export const picLayout = (n: number): PicLayout => (n <= 1 ? 'one' : n === 2 || n === 4 ? 'two' : 'three')
export const isLong = (p: Pic) => !!p.width && !!p.height && p.height / p.width > 2.4
export const isGif = (p: Pic) => /\.gif($|@|\?)/i.test(p.url)
/** 单图的显示比例，限制在 3:4 ~ 2:1 之间，超出的部分裁掉 */
export const singleRatio = (p: Pic) => Math.min(2, Math.max(0.75, p.width && p.height ? p.width / p.height : 1.33))

export const majorOf = (item: any) => item?.modules?.module_dynamic?.major ?? null
export const isGone = (item: any) => !item || item.type === 'DYNAMIC_TYPE_NONE'
export const authorOf = (item: any) => item?.modules?.module_author ?? {}
/** 作者名后面的说明。“投稿了视频”这类看内容就知道，不写 */
export const actionOf = (item: any): string => { const t: string = authorOf(item).pub_action ?? ''; return /^(投稿了|发布了|转发了)/.test(t) ? '' : t }
export const isOwn = (item: any, mid: number) => !!mid && (Number(authorOf(item).mid) === mid && authorOf(item).type !== 'AUTHOR_TYPE_PGC' || !!item?.modules?.module_more?.three_point_items?.some((x: any) => x.type === 'THREE_POINT_DELETE'))

/** 一条动态的纯文字摘要（转发框引用、侧栏列表用） */
export function excerpt(item: any): string {
  if (isGone(item)) return '动态已删除'
  const dyn = item.modules?.module_dynamic, m = dyn?.major
  const desc = cleanNodes(dyn?.desc?.rich_text_nodes).map((n) => n.text).join('') || dyn?.desc?.text || ''
  if (desc) return desc
  if (m?.opus) return [m.opus.title, cleanNodes(m.opus.summary?.rich_text_nodes).map((n: RichNode) => n.text).join('') || m.opus.summary?.text].filter(Boolean).join(' ') || '分享图片'
  return m?.archive?.title ?? m?.pgc?.title ?? (item.orig ? '转发动态' : '动态')
}
export function thumbOf(item: any): string {
  const m = majorOf(item) ?? majorOf(item?.orig)
  return https(m?.archive?.cover ?? m?.opus?.pics?.[0]?.url ?? m?.pgc?.cover ?? '')
}
export function liveInfo(major: any): { room_id: number; title: string; cover: string; area: string; live: boolean; watched: string } | null {
  try {
    const i = JSON.parse(major.live_rcmd.content).live_play_info
    return { room_id: Number(i.room_id), title: i.title, cover: https(i.cover), area: i.area_name ?? '', live: i.live_status === 1, watched: i.watched_show?.text_large ?? '' }
  } catch { return null }
}
/** 列表去掉重复、折叠和广告项 */
export function visibleItems(items: any[]): any[] {
  const seen = new Set<string>()
  return items.filter((i) => i && i.visible !== false && i.id_str && !seen.has(i.id_str) && i.type !== 'DYNAMIC_TYPE_AD' && !!seen.add(i.id_str))
}
