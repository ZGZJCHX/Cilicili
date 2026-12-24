import type { Route } from './types'
import { av2bv } from './bvid'
import { nav } from './nav'
/** 把 B 站链接转成应用内页面；认不出来返回 null */
export function resolveLink(input: string): Route | null {
  let s = input.trim()
  if (/^BV1[0-9A-Za-z]{9}$/.test(s)) return { name: 'video', params: { bvid: s } }
  if (/^av\d+$/i.test(s)) return { name: 'video', params: { bvid: av2bv(s.slice(2)) } }
  if (s.startsWith('//')) s = 'https:' + s
  let u: URL
  try { u = new URL(s) } catch { return null }
  const id = (re: RegExp, t = u.pathname) => re.exec(t)?.[1]
  if (u.protocol === 'bilibili:') {
    const n = id(/^\/(\d+)/)
    if (u.host === 'video' && n) return { name: 'video', params: { bvid: av2bv(n) } }
    if (u.host === 'space' && n) return { name: 'space', params: { mid: +n } }
    if (u.host === 'live' && n) return { name: 'room', params: { id: +n } }
    if ((u.host === 'opus' || u.host === 'following') && id(/(\d{8,})/)) return { name: 'dynamic', params: { id: id(/(\d{8,})/)! } }
    return null
  }
  if (!/(^|\.)bilibili\.com$/.test(u.hostname)) return null
  const p = u.pathname
  const bv = id(/\/(BV1[0-9A-Za-z]{9})/) ?? u.searchParams.get('bvid'), av = id(/\/video\/av(\d+)/i)
  if (bv || av) {
    const page = Number(u.searchParams.get('p')) || undefined, t = Number(u.searchParams.get('t') ?? u.searchParams.get('start_progress')) || undefined
    return { name: 'video', params: { bvid: bv ?? av2bv(av!), p: page, t } }
  }
  if (u.hostname === 'live.bilibili.com' && id(/^\/(?:h5\/|blanc\/)?(\d+)/)) return { name: 'room', params: { id: +id(/^\/(?:h5\/|blanc\/)?(\d+)/)! } }
  if (u.hostname === 'space.bilibili.com' && id(/^\/(\d+)/)) return { name: 'space', params: { mid: +id(/^\/(\d+)/)! } }
  if (u.hostname === 't.bilibili.com' && id(/^\/(\d+)/)) return { name: 'dynamic', params: { id: id(/^\/(\d+)/)! } }
  if (u.hostname === 'search.bilibili.com' && u.searchParams.get('keyword')) return { name: 'search', params: { q: u.searchParams.get('keyword')! } }
  if (id(/\/(?:opus|dynamic)\/(\d+)/)) return { name: 'dynamic', params: { id: id(/\/(?:opus|dynamic)\/(\d+)/)! } }
  if (id(/\/space\/(\d+)/)) return { name: 'space', params: { mid: +id(/\/space\/(\d+)/)! } }
  if (id(/\/bangumi\/play\/ep(\d+)/)) return { name: 'season', params: { epId: +id(/ep(\d+)/)! } }
  if (id(/\/bangumi\/play\/ss(\d+)/)) return { name: 'season', params: { seasonId: +id(/ss(\d+)/)! } }
  if (id(/\/bangumi\/media\/md(\d+)/)) return { name: 'season', params: { mediaId: +id(/md(\d+)/)! } }
  if (id(/\/read\/(?:cv|mobile\/)(\d+)/)) return { name: 'article', params: { cvid: +id(/\/read\/(?:cv|mobile\/)(\d+)/)! } }
  if (u.hostname === 'member.bilibili.com' && !/upload/.test(p)) return { name: 'creator', params: {} }
  return null
}
/** 打开任意链接：能在应用内打开就在应用内，其余交给系统浏览器 */
export async function openLink(url: string) {
  const r = resolveLink(url)
  if (r) return nav.to(r)
  if (/^https?:\/\/(b23\.tv|bili2233\.cn)\//.test(url)) return window.bili.openExternal(url)
  if (/^(https?:)?\/\//.test(url)) window.bili.openExternal(url.startsWith('//') ? 'https:' + url : url)
}
