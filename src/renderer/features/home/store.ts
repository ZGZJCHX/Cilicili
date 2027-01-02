/** 首页推荐列表。放在模块里：页面被回收再打开也还是同一批。 */
import { create } from 'zustand'
import type { BlockRequest, FeedCard, FeedPage, FeedStatus } from '../../../main/features/_feed-core'
import type { SyncState } from '../../../main/features/_block-sync'
import { toast, toastError } from '@/ui'

export const feedApi = {
  next: (n: number) => window.bili.invoke<FeedPage>('feed:next', n),
  status: () => window.bili.invoke<FeedStatus>('feed:status'),
  block: (q: BlockRequest) => window.bili.invoke<Required<BlockRequest>>('feed:block', q),
  unblock: (q: BlockRequest) => window.bili.invoke('feed:unblock', q),
}
/** ipcRenderer 会在报错前加一段英文，去掉它 */
export const clean = (e: unknown) => new Error(String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']*':\s*(\w*Error:\s*)?/, ''))

interface Batch { items: FeedCard[]; top: number }
interface FeedState { items: FeedCard[]; hidden: Set<string>; busy: boolean; error: Error | null; status: FeedStatus | null; past: Batch[] }
export const useFeed = create<FeedState>(() => ({ items: [], hidden: new Set(), busy: false, error: null, status: null, past: [] }))
const set = useFeed.setState, get = useFeed.getState

const PAGE = 30
let running: Promise<void> | null = null
/** 接着往下加载 */
export function loadMore(): Promise<void> {
  return (running ??= (async () => {
    set({ busy: true, error: null })
    try {
      const p = await feedApi.next(PAGE)
      const have = new Set(get().items.map((x) => x.bvid))
      set((s) => ({ items: [...s.items, ...p.items.filter((x) => !have.has(x.bvid))], status: p.status, busy: false }))
    } catch (e) { set({ error: clean(e), busy: false }) } finally { running = null }
  })())
}
/** 换一批，按下就换：下面已经加载、还没滚到的直接当新的一批，不够的由骨架占位并接着取。seen = 已经露出来过的 */
export function refresh(seen: Set<string>, top: number, enough: number) {
  const { items, hidden, past } = get(), old = items.filter((x) => seen.has(x.bvid)), rest = items.filter((x) => !seen.has(x.bvid))
  set({ items: rest, error: null, past: old.length ? [...past, { items: old, top }].slice(-5) : past })
  if (rest.filter((x) => !hidden.has(x.bvid)).length < enough) void loadMore()
}
/** 回到上一批，返回当时的滚动位置 */
export function goBack(): number {
  const { past } = get(), b = past.at(-1)
  if (!b) return 0
  // 刚才那批接在后面，不丢
  const have = new Set(b.items.map((x) => x.bvid))
  set({ items: [...b.items, ...get().items.filter((x) => !have.has(x.bvid))], past: past.slice(0, -1), error: null })
  return b.top
}
/** 屏蔽并给出撤销 */
export async function block(q: BlockRequest, text: string) {
  try {
    const added = await feedApi.block(q)
    toast(text, { action: { label: '撤销', onClick: () => void feedApi.unblock(added).then(() => toast('已撤销'), (e) => toastError(clean(e))) } })
  } catch (e) { toastError(clean(e)) }
}

export const useSync = create<SyncState>(() => ({ state: 'off' }))
let told = false
const synced = (x: SyncState) => {
  useSync.setState(x, true)
  // 一次启动只提示一次，之后在设置里看
  if (x.state === 'error' && !told) { told = true; toast('屏蔽没能同步到账号，已留在这台电脑上，稍后会再试', { bad: true }) }
}
window.bili.on('feed:sync', synced)
void window.bili.invoke<SyncState>('feed:syncState').then(synced)
window.bili.on('feed:hidden', (l: string[]) => set({ hidden: new Set(l) }))
const restart = () => { set({ items: [], past: [], error: null }); void loadMore() }
window.bili.on('feed:status', (status: FeedStatus) => { set({ status }); restart() })
window.bili.on('auth:changed', () => void window.bili.invoke('feed:reset').then(restart))
