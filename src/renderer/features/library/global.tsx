/** 只在播放窗口里起作用：给"播放全部"的队列接上一个、下一个，并让播放页跟着换。 */
import { useEffect } from 'react'
import { IS_PLAYER, nav, useNav } from '@/lib/nav'
import { usePlayer, type PlayTarget } from '@/lib/player-bus'
import { QUEUE_KEY, cidOf, type Queue, type QueueItem } from './queue'

const mine = new WeakSet<Function>()
let queue: Queue | null = null

const target = async (v: QueueItem): Promise<PlayTarget> => {
  const cid = await cidOf(v)
  return { kind: 'video', ...v, cid, route: { name: 'video', params: { bvid: v.bvid, cid } } }
}
/** 接上连播；本视频自己的下一P仍然优先 */
function link(t: PlayTarget) {
  const wrap = (own: PlayTarget['next'], d: 1 | -1) => {
    const f = async () => {
      const o = await own?.()
      if (o && o.bvid === t.bvid) return o
      const list = queue?.items ?? [], i = list.findIndex((v) => v.bvid === t.bvid), v = i < 0 ? undefined : list[i + d]
      return v ? target(v) : null
    }
    mine.add(f); return f
  }
  usePlayer.setState({ target: { ...t, next: wrap(t.next, 1), prev: wrap(t.prev, -1) } })
}
const has = (bvid: string) => !!queue?.items.some((v) => v.bvid === bvid)

export default function QueueLink() {
  useEffect(() => {
    if (!IS_PLAYER) return
    return usePlayer.subscribe((s, p) => {
      const t = s.target, before = p.target?.bvid
      if (!t || (t.next && mine.has(t.next))) return
      void window.bili.store.get<Queue>(QUEUE_KEY).then((q) => {
        queue = q
        const cur = usePlayer.getState().target
        if (!cur || cur.bvid !== t.bvid || (cur.next && mine.has(cur.next)) || !has(cur.bvid)) return
        link(cur)
        // 队列自己跳到下一个视频时，播放页还停在上一个
        const r = useNav.getState().stack[useNav.getState().index].route
        if (before && before !== cur.bvid && has(before) && r.name === 'video' && r.params.bvid === before) nav.replace('video', { bvid: cur.bvid, cid: cur.cid })
      })
    })
  }, [])
  return null
}
