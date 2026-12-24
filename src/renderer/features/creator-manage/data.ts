/** 稿件管理和粉丝管理共用的接口地址、类型与小工具。字段以 docs/api/creator-manage.md 为准 */
import { useEffect } from 'react'
import { useInfiniteQuery, type QueryKey } from '@tanstack/react-query'
import { A, M, api } from '@/lib/api'
import { queryClient } from '@/lib/query'
import { nav } from '@/lib/nav'
import { toast, toastError } from '@/ui'

export { A, M, api, queryClient }
/** 创作中心域名下的请求要带它自己的 Referer */
export const REF = { referer: M + '/' }
export const mget = <T = any>(path: string, params?: Record<string, unknown>) => api.get<T>(M + path, params, REF)

export const https = (u?: string) => (!u ? '' : u.startsWith('//') ? 'https:' + u : u.replace(/^http:/, 'https:'))
export const copy = (text: string, done = '已复制链接') => window.bili.clipboard.writeText(text).then(() => toast(done), toastError)
export const webPage = (url: string, title: string) => nav.go('web', { url, title })

/** 页码分页。第一屏不够时调用方靠 <LoadMore> 接着取 */
export function usePaged<T>(key: QueryKey, load: (pn: number) => Promise<{ items: T[]; more: boolean; total?: number; extra?: any }>) {
  const q = useInfiniteQuery({ queryKey: key, queryFn: ({ pageParam }) => load(pageParam), initialPageParam: 1, getNextPageParam: (last, all) => (last.more ? all.length + 1 : undefined) })
  return { ...q, items: (q.data?.pages.flatMap((p) => p.items) ?? []) as T[], total: q.data?.pages[0]?.total, extra: q.data?.pages[0]?.extra }
}

/** 隐藏后重新显示时刷新一次（发完稿、改完合集回来能看到变化） */
export function useRefreshOnShow(key: string) {
  useEffect(() => { void queryClient.invalidateQueries({ queryKey: ['cm', key] }) }, [])
}
