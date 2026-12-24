/** 我的全部关注，固定管理和隐藏名单共用 */
import { useQuery } from '@tanstack/react-query'
import { A, api, ApiError } from '@/lib/api'
import { useMe } from '@/lib/me'
import { pinsApi, type Pin } from '@/lib/pins'
export interface Follow extends Pin { sign: string; mtime: number; groups: number[]; /** 最常访问的名次 */ rank: number }
export interface Group { id: number; name: string; count: number }
const PS = 50
async function loadAll(vmid: number): Promise<Follow[]> {
  const get = (pn: number) => api.get(A + '/x/relation/followings', { vmid, pn, ps: PS, order: 'desc', order_type: 'attention' }, { referer: 'https://space.bilibili.com/' })
  const first = await get(1), pages: any[][] = [first.list ?? []], last = Math.ceil(first.total / PS)
  let pn = 2
  await Promise.all([0, 1, 2].map(async () => { while (pn <= last) { const n = pn++; pages[n - 1] = (await get(n)).list ?? [] } }))
  const seen = new Set<number>()
  return pages.flat().filter((x) => !seen.has(x.mid) && seen.add(x.mid)).map((x, rank) => ({ mid: x.mid, name: x.uname, face: x.face, sign: (x.sign ?? '').replace(/\s+/g, ' '), mtime: x.mtime ?? 0, groups: x.tag?.length ? x.tag : [0], rank }))
}
export function useFollows() {
  const me = useMe()
  const q = useQuery({ queryKey: ['follows', me?.mid], enabled: !!me, staleTime: 5 * 60e3, queryFn: () => { if (!me!.isLogin) throw new ApiError(-101, '需要登录'); return loadAll(me!.mid) } })
  const groups = useQuery({ queryKey: ['follows', 'groups', me?.mid], enabled: !!me?.isLogin, staleTime: 5 * 60e3, queryFn: async (): Promise<Group[]> => ((await api.get(A + '/x/relation/tags')) ?? []).map((t: any) => ({ id: t.tagid, name: t.name, count: t.count })) }).data ?? []
  return { ...q, groups }
}
/** 多翻几页动态，让“最近更新”的排序覆盖更多 UP */
export const useRecentActivity = (enabled: boolean) => useQuery({
  queryKey: ['follows', 'activity'], enabled, staleTime: 5 * 60e3,
  queryFn: async () => {
    let offset = ''
    for (let page = 1; page <= 10; page++) {
      const d = await api.get(A + '/x/polymer/web-dynamic/v1/feed/all', { type: 'all', page, offset: offset || undefined, timezone_offset: -480 })
      pinsApi.observe((d?.items ?? []).map((i: any) => i.modules?.module_author).filter((a: any) => a?.type === 'AUTHOR_TYPE_NORMAL').map((a: any) => ({ mid: Number(a.mid), ts: Number(a.pub_ts) || 0 })))
      if (!d?.has_more) break
      offset = d.offset
    }
    return true
  },
})
