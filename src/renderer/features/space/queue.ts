/** “播放全部”。视频在独立播放窗口里放，队列经本地存储带过去，由那边的 global.tsx 接到播放器上 */
import { A, api } from '@/lib/api'
import { IS_PLAYER, nav, useNav } from '@/lib/nav'
import { usePlayer, type PlayTarget } from '@/lib/player-bus'
import type { VideoItem } from '@/lib/types'
import { toast } from '@/ui'

const KEY = 'space-queue'
/** 隔太久的队列作废，免得之后单独打开其中某个视频时又接着连播 */
const TTL = 12 * 3600e3
interface Queue { list: string[]; at: number }
type Step = NonNullable<PlayTarget['next']>
const ours = new WeakSet<Step>()

async function targetFor(bvid: string, from: string): Promise<PlayTarget> {
  const d = await api.get(A + '/x/web-interface/view', { bvid })
  const r = useNav.getState().stack[useNav.getState().index].route
  if (r.name === 'video' && r.params.bvid === from) nav.replace('video', { bvid })
  return { kind: 'video', bvid, aid: d.aid, cid: d.cid, title: d.title, cover: d.pic, author: d.owner?.name, duration: d.duration, route: { name: 'video', params: { bvid } } }
}

let busy = false
async function inject() {
  const t = usePlayer.getState().target
  if (busy || !t || t.kind !== 'video' || (t.next && ours.has(t.next))) return
  busy = true
  try {
    const q = await window.bili.store.get<Queue>(KEY)
    const now = usePlayer.getState().target
    const i = q && Date.now() - q.at < TTL ? q.list.indexOf(t.bvid) : -1
    if (!q || i < 0 || !now || now.cid !== t.cid) return
    // 同一个视频的分 P 先按原来的顺序走，走完才换到队列里的下一个
    const step = (d: number, own?: Step) => {
      const f: Step = async () => {
        const part = await own?.()
        if (part && part.bvid === t.bvid) return part
        return q.list[i + d] ? targetFor(q.list[i + d], t.bvid) : null
      }
      ours.add(f)
      return f
    }
    usePlayer.setState({ target: { ...now, next: step(1, now.next), prev: step(-1, now.prev) } })
  } finally { busy = false }
}
export function watchQueue() {
  if (!IS_PLAYER) return
  void inject()
  return usePlayer.subscribe((s, p) => { if (s.target !== p.target) void inject() })
}

export async function playAll(videos: VideoItem[], start = 0) {
  if (!videos.length) return toast('这里还没有可以播放的视频')
  const list = videos.map((v) => v.bvid)
  await window.bili.store.set(KEY, { list, at: Date.now() } satisfies Queue)
  toast(`按顺序播放 ${list.length} 个视频`)
  nav.go('video', { bvid: list[start] })
}
