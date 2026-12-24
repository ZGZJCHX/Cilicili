/** 搜索接口数据 → 应用内类型。纯函数，广告和付费推广在这里丢掉。 */
import { plain } from '../../lib/format'
import type { VideoItem } from '../../lib/types'

export const text = (h: unknown) => plain(String(h ?? ''))

/** "137:7" / "1:02:03" → 秒 */
export const seconds = (d: unknown) => String(d ?? '').split(':').reduce((t, x) => t * 60 + (Number(x) || 0), 0)

/** 视频条目里混进来的广告、课堂、充电专属都不要 */
export const isRealVideo = (v: any) => !!v?.bvid && v.type === 'video' && !v.biz_data && !v.is_charge_video

export const toVideo = (v: any): VideoItem => ({
  bvid: v.bvid, aid: v.aid, title: text(v.title), cover: v.pic, duration: seconds(v.duration),
  author: { mid: v.mid, name: v.author, face: v.upic }, view: Number(v.play) || 0, danmaku: v.video_review ?? v.danmaku,
  pubdate: v.pubdate, badge: v.is_union_video ? '合作' : undefined,
})

export const toRoom = (r: any): VideoItem => ({
  key: 'live' + r.roomid, bvid: '', title: text(r.title), cover: r.user_cover || r.cover,
  author: { mid: r.uid, name: text(r.uname), face: r.uface }, view: r.watched_show?.switch ? r.watched_show.num : r.online,
  badge: text(r.cate_name) || '直播中', route: { name: 'room', params: { id: r.roomid } },
})

/** 把接口标出来的命中词收集起来，界面上用它们做高亮 */
export function hitWords(raw: unknown, into: Set<string>) {
  if (typeof raw === 'string') { for (const m of raw.matchAll(/<em class="keyword">(.*?)<\/em>/g)) into.add(text(m[1]).toLowerCase()) }
  else if (raw && typeof raw === 'object') for (const x of Object.values(raw)) hitWords(x, into)
}
