/** 播放全部。播放在独立窗口里，所以队列经 store 交过去，由那边的 global.tsx 接上连播。 */
import { A, api } from '@/lib/api'
import { nav } from '@/lib/nav'
import { toast, toastError } from '@/ui'

export interface QueueItem { bvid: string; aid: number; cid: number; title: string; cover: string; author?: string; duration?: number }
export interface Queue { id: number; items: QueueItem[] }
export const QUEUE_KEY = 'library-queue'
/** 有些列表接口不给 cid，轮到它时再查 */
export const cidOf = async (v: QueueItem) => (v.cid ||= (await api.get(A + '/x/player/pagelist', { bvid: v.bvid }))[0].cid)

/** more 用来把后面还没加载的页接上 */
export async function playAll(list: QueueItem[], more?: () => Promise<QueueItem[] | null>) {
  const items = list.filter((v) => v.bvid)
  if (!items.length) return toast('没有可以播放的视频')
  try {
    // 播放窗口拿不到这里的翻页函数，开播前先把剩下的页取完
    while (more && items.length < 500) { const n = await more(); if (!n?.length) break; items.push(...n) }
    const cid = await cidOf(items[0])
    await window.bili.store.set(QUEUE_KEY, { id: Date.now(), items } satisfies Queue)
    nav.go('video', { bvid: items[0].bvid, cid })
  } catch (e) { toastError(e) }
}
