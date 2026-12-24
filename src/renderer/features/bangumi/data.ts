export interface FollowItem {
  season_id: number; title: string; cover: string; season_type: number; is_finish: number; progress: string
  new_ep?: { index_show?: string }
}
export interface TimelineDay {
  date: string; date_ts: number; day_of_week: number; is_today: number
  episodes: { season_id: number; episode_id: number; title: string; cover: string; square_cover?: string; ep_cover?: string; pub_index: string; pub_time: string; published: number; follow: number; delay: number; delay_index?: string; delay_reason?: string }[] | null
}
export interface Condition {
  filter: { field: string; name: string; values: { keyword: string; name: string }[] }[]
  order: { field: string; name: string; sort: string }[]
}
export interface IndexItem { season_id: number; title: string; cover: string; badge: string; index_show: string; order: string; score: string }

/** 连载中且最新一话比看到的那话靠后。进度是现成文案，认不出数字时不标 */
export function hasUpdate(x: Pick<FollowItem, 'is_finish' | 'progress' | 'new_ep'>): boolean {
  if (x.is_finish) return false
  const seen = /^看到第(\d+)[话集]/.exec(x.progress)?.[1]
  const latest = /第(\d+)[话集]/.exec(x.new_ep?.index_show ?? '')?.[1]
  return !!seen && !!latest && +latest > +seen
}
