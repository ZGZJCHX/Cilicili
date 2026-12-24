import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { A, ApiError, api } from '@/lib/api'
import { hitWords, isRealVideo } from './convert'

export type SearchType = 'all' | 'video' | 'media_bangumi' | 'media_ft' | 'live_room' | 'bili_user' | 'article'
export interface Filters { order: string; duration: number; days: number; zone: number; sub: number }
export const NO_FILTERS: Filters = { order: 'totalrank', duration: 0, days: 0, zone: 0, sub: 0 }

const H = { referer: 'https://search.bilibili.com/' }
const get = async (path: string, params: Record<string, unknown>) => {
  const d = await api.get(A + path, params, { wbi: true, ...H })
  if (d?.v_voucher) throw new ApiError(-352, '操作太频繁，B 站暂时拦截了请求')
  return d
}
/** 快捷项“最近 N 天”：含今天，到今天 23:59:59 */
function range(days: number) {
  if (!days) return {}
  const end = new Date(); end.setHours(23, 59, 59, 0)
  const e = Math.floor(end.getTime() / 1000)
  return { pubtime_begin_s: e - days * 86400 + 1, pubtime_end_s: e }
}

export interface Page { items: any[]; page: number; pages: number; total: number; hits: string[] }
const page = (items: any[], p: number, pages: number, total: number): Page => {
  const hits = new Set<string>(); hitWords(items, hits)
  return { items, page: p, pages, total, hits: [...hits] }
}

/** 综合第一页：匹配的 UP 主 / 番剧 / 影视、视频，以及各分类的数量 */
export function useOverview(q: string) {
  return useQuery({
    queryKey: ['search', 'all', q], enabled: !!q, staleTime: 5 * 60e3,
    queryFn: async () => {
      const d = await get('/x/web-interface/wbi/search/all/v2', { keyword: q, page: 1, page_size: 42 })
      const mod = (t: string): any[] => d?.result?.find((m: any) => m.result_type === t)?.data ?? []
      const info = d?.pageinfo ?? {}
      const users = mod('bili_user'), pgc = [...mod('media_bangumi'), ...mod('media_ft')], videos = mod('video').filter(isRealVideo)
      const hits = new Set<string>(); hitWords([users, pgc, videos], hits)
      const n = (k: string): number | undefined => info[k]?.numResults
      return {
        users, pgc, videos, hits: [...hits], pages: Number(d?.numPages) || 1,
        counts: { video: n('video'), media_bangumi: n('media_bangumi'), media_ft: n('media_ft'), live_room: n('live_room'), bili_user: n('bili_user'), article: n('article') } as Partial<Record<SearchType, number>>,
      }
    },
  })
}

/** 分类搜索，逐页取 */
export function useTypeSearch(q: string, type: Exclude<SearchType, 'all'>, params: Record<string, unknown>, o: { from?: number; enabled?: boolean } = {}) {
  return useInfiniteQuery({
    queryKey: ['search', type, q, params, o.from ?? 1], enabled: !!q && o.enabled !== false, staleTime: 5 * 60e3, placeholderData: keepPreviousData,
    initialPageParam: o.from ?? 1,
    queryFn: async ({ pageParam }) => {
      const d = await get('/x/web-interface/wbi/search/type', { search_type: type, keyword: q, page: pageParam, page_size: type === 'video' ? 42 : type === 'live_room' ? 40 : 20, ...params })
      let items: any[] = Array.isArray(d?.result) ? d.result : []
      if (type === 'video') items = items.filter(isRealVideo)
      return page(items, pageParam, Number(d?.numPages) || 0, Number(d?.numResults) || 0)
    },
    getNextPageParam: (l) => (l.page < l.pages ? l.page + 1 : undefined),
  })
}

export const videoParams = (f: Filters) => ({ order: f.order, duration: f.duration, tids: f.sub || f.zone, ...range(f.days) })
