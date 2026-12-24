/** 卡片之间共享的操作结果：点赞、删除。 */
import { createContext } from 'react'
import { create } from 'zustand'
import { A, api } from '@/lib/api'
import { toast, toastError } from '@/ui'

interface State { likes: Record<string, { on: boolean; count: number }>; removed: Record<string, true> }
export const useDyn = create<State>(() => ({ likes: {}, removed: {} }))

/** 有阅读栏时由外面提供：在旁边打开这条动态，而不是跳到详情页。from 是所在卡片的 id */
export const OpenCtx = createContext<((item: any, from: string, comments?: boolean) => void) | null>(null)

const pending = new Set<string>()
export async function toggleLike(id: string, cur: { on: boolean; count: number }) {
  if (pending.has(id)) return
  pending.add(id)
  const next = { on: !cur.on, count: Math.max(0, cur.count + (cur.on ? -1 : 1)) }
  const set = (v: typeof cur) => useDyn.setState((s) => ({ likes: { ...s.likes, [id]: v } }))
  set(next)
  try { await api.post(A + '/x/dynamic/feed/dyn/thumb', undefined, { json: { dyn_id_str: id, up: next.on ? 1 : 2 }, csrf: 'query', referer: 'https://t.bilibili.com/' }) }
  catch (e) { set(cur); toastError(e) }
  finally { pending.delete(id) }
}
export async function removeDynamic(id: string): Promise<boolean> {
  try {
    await api.post(A + '/x/dynamic/feed/operate/remove', undefined, { json: { dyn_id_str: id }, params: { platform: 'web' }, csrf: 'query', referer: 'https://t.bilibili.com/' })
    useDyn.setState((s) => ({ removed: { ...s.removed, [id]: true } }))
    toast('已删除')
    return true
  } catch (e) { toastError(e); return false }
}
const relation = (fid: number, act: 1 | 2) => api.post(A + '/x/relation/modify', { fid, act, re_src: 11 })
export async function follow(mid: number, name: string, on: boolean, done?: (on: boolean) => void) {
  done?.(on)
  try {
    await relation(mid, on ? 1 : 2)
    toast(on ? `已关注 ${name}` : `已取消关注 ${name}`, on ? {} : { action: { label: '撤销', onClick: () => void follow(mid, name, true, done) } })
  } catch (e) { done?.(!on); toastError(e) }
}
