import { A, api, ApiError } from '@/lib/api'
import type { DmEvent, ScEvent } from './protocol'
import { parseSuperChat } from './protocol'
import type { VideoItem } from '@/lib/types'

export const L = 'https://api.live.bilibili.com'
export const referer = 'https://live.bilibili.com/'
export const lget = <T = any>(path: string, params?: Record<string, unknown>, wbi?: boolean) => api.get<T>(L + path, params, { referer, wbi })

export interface Room {
  id: number; uid: number; title: string; cover: string; keyframe: string; status: number; startTime: number; online: number
  area: string; parent: string; desc: string; uname: string; face: string; fans: number; news: string; watched: string; placeholder: string
}

/** 简介里可能带 HTML，只留文字 */
const textOf = (html: string) => new DOMParser().parseFromString((html ?? '').replace(/<br\s*\/?>|<\/p>/gi, '\n'), 'text/html').body.textContent?.trim() ?? ''

export async function loadRoom(id: number): Promise<Room> {
  try {
    const d = await lget('/xlive/web-room/v1/index/getInfoByRoom', { room_id: id }, true)
    const r = d.room_info, a = d.anchor_info
    return {
      id: r.room_id, uid: r.uid, title: r.title, cover: r.cover, keyframe: r.keyframe, status: r.live_status, startTime: r.live_start_time, online: r.online,
      area: r.area_name, parent: r.parent_area_name, desc: textOf(r.description), uname: a.base_info.uname, face: a.base_info.face,
      fans: a.relation_info?.attention ?? 0, news: d.news_info?.content ?? '', watched: d.watched_show?.switch ? d.watched_show.text_large : '', placeholder: d.room_config_info?.dm_text ?? '',
    }
  } catch (e) {
    if (e instanceof ApiError && e.needLogin) throw e
    // 完整接口容易被风控，退回轻量接口
    const r = await lget('/room/v1/Room/get_info', { room_id: id })
    const a = await lget('/live_user/v1/UserInfo/get_anchor_in_room', { roomid: r.room_id }).catch(() => null)
    return {
      id: r.room_id, uid: r.uid, title: r.title, cover: r.user_cover, keyframe: r.keyframe, status: r.live_status,
      startTime: r.live_status === 1 ? Date.parse(String(r.live_time).replace(' ', 'T') + '+08:00') / 1000 : 0, online: r.online,
      area: r.area_name, parent: r.parent_area_name, desc: textOf(r.description), uname: a?.info?.uname ?? '', face: a?.info?.face ?? '', fans: r.attention ?? 0, news: '', watched: '', placeholder: '',
    }
  }
}

/** 进房时先填几条历史弹幕和还在展示的醒目留言 */
export async function loadHistory(roomId: number): Promise<{ dms: DmEvent[]; scs: ScEvent[] }> {
  const [h, sc] = await Promise.all([
    lget('/xlive/web-room/v1/dM/gethistory', { roomid: roomId, room_type: 0 }).catch(() => null),
    lget('/av/v1/SuperChat/getMessageList', { room_id: roomId }).catch(() => null),
  ])
  return {
    dms: (h?.room ?? []).map((m: any): DmEvent => ({
      type: 'dm', id: m.id_str || `h${m.uid}-${m.timeline}-${m.text}`, uid: m.uid, name: m.nickname, text: m.text, color: 0xffffff, mode: 1, size: 25, guard: m.guard_level ?? 0, admin: !!m.isadmin,
      ...(m.medal?.length ? { medal: { level: m.medal[0], name: m.medal[1], color: m.medal[4] } } : {}),
      ...(m.dm_type === 1 && m.emoticon?.url ? { image: { url: m.emoticon.url, w: m.emoticon.width || 60, h: m.emoticon.height || 60 } } : {}),
    })),
    scs: (sc?.list ?? []).map(parseSuperChat),
  }
}

export interface Emoticon { emoji: string; url: string; emoticon_unique: string; perm: number; width: number; height: number; unlock_show_text?: string }
export interface EmotePack { pkg_id: number; pkg_name: string; /** 3 = 文字里夹带的小表情 */ pkg_type: number; current_cover: string; emoticons: Emoticon[] }
export const loadEmotes = async (roomId: number): Promise<EmotePack[]> => (await lget('/xlive/web-ucenter/v2/emoticon/GetEmoticons', { platform: 'pc', room_id: roomId }))?.data ?? []

/** 发弹幕。code=0 但 message 是 f/k 表示被屏蔽词吞掉 */
export async function sendDanmu(roomId: number, rnd: number, msg: string, emote = false) {
  const r = await window.bili.request({
    url: L + '/msg/send', method: 'POST', wbi: true, referer, params: { web_location: '444.8' },
    form: { bubble: 0, msg, color: 16777215, mode: 1, fontsize: 25, rnd, roomid: roomId, ...(emote ? { dm_type: 1 } : {}) },
  })
  const b = r.body as any
  if (r.error || !b) throw new Error(r.error ?? '发送失败')
  if (b.code === -9999) throw new Error(b.message)
  if (b.code === -101) throw new Error('登录后才能发弹幕')
  if (b.code === 10030) throw new Error('发得太快了，等一下再发')
  if (b.code === 1003) throw new Error('你在这个直播间被禁言了')
  if (b.code !== 0) throw new Error(b.message || `发送失败（${b.code}）`)
  if (b.message === 'f' || b.message === 'k') throw new Error('弹幕里有屏蔽词，没有发出去')
}

export const isFollowing = async (uid: number) => [1, 2, 6].includes((await api.get(A + '/x/relation', { fid: uid }))?.attribute)
export const setFollow = (uid: number, on: boolean) => api.post(A + '/x/relation/modify', { fid: uid, act: on ? 1 : 2, re_src: 11 }, { referer })

/** 下播后给点东西看：录像（直播回放记录，没有就找回放投稿）和 UP 的最近投稿 */
export async function loadOffline(roomId: number, uid: number): Promise<{ records: VideoItem[]; videos: VideoItem[] }> {
  const archives = async (keywords: string) => ((await api.get(A + '/x/series/recArchivesByKeywords', { mid: uid, keywords, ps: 12, pn: 1, orderby: 'pubdate' }).catch(() => null))?.archives ?? [])
    .map((v: any): VideoItem => ({ bvid: v.bvid, aid: v.aid, title: v.title, cover: v.pic, pubdate: v.pubdate, duration: v.duration, view: v.stat?.view }))
  const [rec, back, recent] = await Promise.all([
    lget('/xlive/web-room/v1/record/getList', { room_id: roomId, page: 1, page_size: 12 }).catch(() => null), archives('直播回放'), archives(''),
  ])
  const records: VideoItem[] = rec?.list?.length
    ? rec.list.map((r: any): VideoItem => ({ bvid: '', key: r.rid, title: r.title, cover: r.cover, pubdate: r.start_timestamp, duration: r.duration, route: { name: 'web', params: { url: `https://live.bilibili.com/record/${r.rid}` } } }))
    : back
  const have = new Set(records.map((v) => v.bvid))
  return { records, videos: recent.filter((v: VideoItem) => !have.has(v.bvid)) }
}
