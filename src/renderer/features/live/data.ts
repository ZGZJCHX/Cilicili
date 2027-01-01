import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useMe } from '@/lib/me'

const L = 'https://api.live.bilibili.com'
const get = <T = any>(path: string, params?: Record<string, unknown>) => api.get<T>(L + path, params, { referer: 'https://live.bilibili.com/' })

export interface LiveCard { id: number; uid: number; title: string; uname: string; face: string; cover: string; online: number; area: string; watched?: string; /** 开播的秒级时间戳，没有就是 0 */ since?: number }

const card = (r: any): LiveCard => ({
  id: r.roomid ?? r.room_id, uid: r.uid ?? r.mid ?? r.up_id ?? 0, title: r.title, uname: r.uname, face: r.face,
  cover: r.cover || r.cover_from_user || r.user_cover || r.keyframe || r.system_cover, online: r.online, area: r.area_v2_name ?? '',
  watched: r.watched_show?.switch ? r.watched_show.text_large : undefined,
})

/** 正在直播的关注，一次取全（每页 10 个） */
export async function followedLive(): Promise<LiveCard[]> {
  const out: any[] = [], seen = new Set<number>()
  for (let page = 1; page <= 30; page++) {
    const d = await get('/xlive/web-ucenter/v1/xfetter/GetWebList', { page, page_size: 10 })
    const rooms = d?.rooms ?? d?.list ?? []
    out.push(...rooms)
    if (!rooms.length || out.length >= (d?.count ?? 0)) break
  }
  // 翻页期间有人开播、下播，会有重复。这个接口的 liveTime 是开播时间戳，live_time 是已播秒数
  return out.filter((r) => r.live_status === 1 && !seen.has(r.room_id) && !!seen.add(r.room_id)).map((r) => ({ ...card(r), since: r.liveTime || (r.live_time ? Math.floor(Date.now() / 1000) - r.live_time : 0) }))
}
/** 关注的人里正在直播的。直播页和 UP 页共用一份 */
export function useFollowedLive() {
  const me = useMe()
  return useQuery({ queryKey: ['live', 'followed', me?.mid], queryFn: followedLive, enabled: !!me?.isLogin, staleTime: 30e3, refetchInterval: 60e3 })
}

const wanted = (r: any) => !r.is_ad && r.area_v2_parent_name !== '购物'

export interface Area { id: number; name: string; subs: { id: number; name: string }[] }
export async function areas(): Promise<Area[]> {
  const d = await get<any[]>('/room/v1/Area/getList')
  // 购物区全是带货，不做
  return (d ?? []).filter((a) => a.name !== '购物').map((a) => ({ id: Number(a.id), name: a.name, subs: (a.list ?? []).map((x: any) => ({ id: Number(x.id), name: x.name })) }))
}

export interface RoomPageData { list: LiveCard[]; more: boolean }
const SIZE = 30
export async function areaRooms(parent: number, area: number, page: number): Promise<RoomPageData> {
  const d = await get('/room/v3/area/getRoomList', { platform: 'web', parent_area_id: parent, area_id: area, sort_type: 'online', page, page_size: SIZE })
  const list: any[] = d?.list ?? []
  return { list: list.filter(wanted).map(card), more: list.length > 0 && page * SIZE < (d?.count ?? 0) }
}

/** 推荐：首页的推荐位打头，后面接全站列表 */
export async function recommended(page: number): Promise<RoomPageData> {
  if (page > 1) return areaRooms(0, 0, page - 1)
  const [home, all] = await Promise.all([get('/xlive/web-interface/v1/index/getList', { platform: 'web' }).catch(() => null), areaRooms(0, 0, 1)])
  const top: any[] = [...(home?.recommend_room_list ?? []), ...(home?.room_list ?? []).filter((m: any) => /推荐/.test(m.module_info?.title)).flatMap((m: any) => m.list)]
  return { list: [...top.filter(wanted).map(card), ...all.list], more: all.more }
}
