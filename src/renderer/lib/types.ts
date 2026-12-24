/** 全应用通用的视频卡片。各页面把接口数据转成它，再交给 <VideoCard>/<VideoGrid>。 */
export interface VideoItem {
  /** 列表 key，默认 bvid */
  key?: string
  bvid: string
  aid?: number
  cid?: number
  title: string
  cover: string
  /** 秒 */
  duration?: number
  author?: { mid: number; name: string; face?: string }
  view?: number
  danmaku?: number
  /** 秒级时间戳 */
  pubdate?: number
  /** 代替发布时间显示的文字，如观看时刻 21:40 */
  when?: string
  /** 已看秒数；-1 = 看完 */
  progress?: number
  /** 封面左上角小标，如 "充电专属"、"合作" */
  badge?: string
  /** 作者行前的小标，如 "已关注"、"4万点赞" */
  reason?: string
  /** 点击时去别的页面（番剧、直播等）；不给就打开视频 */
  route?: Route
}
export type CreatorTab = 'overview' | 'content' | 'data' | 'comments' | 'danmaku' | 'fans' | 'upload'
export type LibraryTab = 'history' | 'later' | 'fav' | 'bangumi'
export type MessageTab = 'chat' | 'reply' | 'at' | 'like' | 'system'
/** 路由表：页面名 → 参数 */
export interface Routes {
  home: {}
  /** mid 有值 = 只看这个 UP */
  following: { mid?: number; tab?: 'all' | 'video' }
  bangumi: {}
  live: {}
  library: { tab?: LibraryTab; folder?: number }
  creator: { tab?: CreatorTab; bvid?: string }
  messages: { tab?: MessageTab; talker?: number }
  search: { q: string; type?: string }
  /** 视频播放页。reply = 定位到这条评论（root 是所在楼） */
  video: { bvid: string; cid?: number; p?: number; t?: number; reply?: { root: number; rpid: number } }
  season: { seasonId?: number; epId?: number; mediaId?: number }
  room: { id: number }
  space: { mid: number; tab?: string }
  /** 动态 / 图文详情 */
  dynamic: { id: string; reply?: { root: number; rpid: number } }
  article: { cvid: number; reply?: { root: number; rpid: number } }
  settings: { section?: string }
  /** 内嵌官方网页（没有原生页面时的后备） */
  web: { url: string; title?: string }
}
export type RouteName = keyof Routes
export type Route = { [K in RouteName]: { name: K; params: Routes[K] } }[RouteName]
