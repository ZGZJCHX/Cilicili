/** 删除类操作：先从界面上藏起来，确认写成功后从缓存里剔掉；可撤销的延后提交。 */
import { create } from 'zustand'
import type { InfiniteData, QueryKey } from '@tanstack/react-query'
import { queryClient } from '@/lib/query'
import { toast, toastError } from '@/ui'

export const useHidden = create<{ keys: Set<string> }>(() => ({ keys: new Set() }))
const mark = (keys: string[], on: boolean) => useHidden.setState((s) => { const n = new Set(s.keys); keys.forEach((k) => (on ? n.add(k) : n.delete(k))); return { keys: n } })

export interface Removal {
  keys: string[]
  commit(): Promise<unknown>
  /** 要剔除条目的缓存 */
  cache: QueryKey
  /** 单页数据 → 剔除后的单页数据 */
  prune(page: any): any
}
async function run(r: Removal) {
  try {
    await r.commit()
    queryClient.setQueriesData<any>({ queryKey: r.cache }, (d: any) => (!d ? d : 'pages' in d ? { ...(d as InfiniteData<unknown>), pages: d.pages.map(r.prune) } : r.prune(d)))
    return true
  } catch (e) { toastError(e); return false } finally { mark(r.keys, false) }
}
/** 已经确认过的删除：立刻隐藏并提交 */
export function removeNow(r: Removal) { mark(r.keys, true); return run(r) }
/** 带"撤销"的删除：提示消失后才真正提交 */
export function removeUndoable(text: string, r: Removal) {
  mark(r.keys, true)
  const t = window.setTimeout(() => void run(r), 6000)
  toast(text, { action: { label: '撤销', onClick: () => { clearTimeout(t); mark(r.keys, false) } } })
}
export const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))
