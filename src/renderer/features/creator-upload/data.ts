import { useQuery } from '@tanstack/react-query'
import { M, api } from '@/lib/api'
import { useMe } from '@/lib/me'
const opt = { referer: M + '/platform/upload/video/frame' }
const HOUR = 3600e3
export interface Statement { id: number; content: string }
export interface Pre { myinfo: { banned: boolean; identify_check: { code: number; msg: string }; uploadsize?: Record<string, boolean> }; neutral_mark: { tips: string; mark_list: Statement[] }; watermark?: { state: number } }
export interface Season { season: { id: number; title: string }; sections?: { sections?: { id: number; title: string }[] | null } | null }
const q = <T,>(on: boolean, mid: number | undefined, name: string, path: string, params: Record<string, unknown> = {}) => useQuery({ queryKey: ['upload', name, mid], enabled: on, staleTime: HOUR, queryFn: () => api.get<T>(M + path, params, opt) })
export function useMeta() {
  const mid = useMe()?.mid, on = !!mid
  const pre = q<Pre>(on, mid, 'pre', '/x/vupre/web/archive/pre', { lang: 'ch' })
  const types = q<{ type_list: { id: number; name: string }[] }>(on, mid, 'types', '/x/vupre/web/archive/human/type2/list')
  const white = q<Record<string, unknown>>(on, mid, 'white', '/x/vupre/web/archive/white')
  const seasons = q<{ seasons: Season[] | null }>(on, mid, 'seasons', '/x2/creative/web/seasons', { pn: 1, ps: 30, order: 'desc', sort: 'mtime', filter: 1 })
  const size = pre.data?.myinfo.uploadsize
  const gb = size?.['32-64'] ? 64 : size?.['16-32'] ? 32 : size?.['8-16'] ? 16 : 8
  return { pre, types, white: white.data ?? {}, seasons: seasons.data?.seasons ?? [], maxGB: gb }
}
export const useTagIdeas = (title: string, filename: string) => useQuery({
  queryKey: ['upload', 'tags', title, filename], enabled: !!(title || filename), staleTime: HOUR, placeholderData: (p: string[] | undefined) => p,
  queryFn: async () => (await api.get<{ tag: string }[] | null>(M + '/x/vupre/web/tag/recommend', { upload_id: '', subtype_id: '', title, filename, description: '', cover_url: '' }, opt) ?? []).map((t) => t.tag),
})
