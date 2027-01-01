import { toast, toastError } from '@/ui'
import { nav, useNav } from '@/lib/nav'
import { collAll as fetchAll } from './data'
import { playAll } from './queue'

/** 从内容页回到列表：是从列表点进来的就后退（保留滚动位置），否则原地换过去 */
export function upTo(mid: number, tab: string) {
  const { stack, index } = useNav.getState()
  const prev = stack[index - 1]?.route
  if (prev?.name === 'space' && prev.params.mid === mid && (prev.params.tab ?? 'videos') === tab) nav.back()
  else nav.replace('space', { mid, tab })
}

export interface CollRef { kind: 's' | 'r'; id: number }
/** 取回整个合集/系列后从头播放 */
export async function collAll(mid: number, c: CollRef, me: number, reverse = false) {
  toast('正在读取列表')
  try { playAll(await fetchAll(mid, c.kind, c.id, reverse, me)) } catch (e) { toastError(e) }
}
