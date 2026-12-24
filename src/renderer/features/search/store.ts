/** 搜索历史和热搜开关，只存在本机 */
import { create } from 'zustand'

interface State { history: string[]; hotOff: boolean }
export const useSearchStore = create<State>(() => ({ history: [], hotOff: false }))
const loaded = window.bili.store.get<State>('search').then((s) => {
  if (s) useSearchStore.setState({ history: s.history ?? [], hotOff: !!s.hotOff })
}).catch(() => {})
const update = (f: (s: State) => Partial<State>) => loaded.then(() => {
  useSearchStore.setState(f(useSearchStore.getState()))
  const { history, hotOff } = useSearchStore.getState()
  return window.bili.store.set('search', { history, hotOff })
})
export const addHistory = (q: string) => update((s) => ({ history: [q, ...s.history.filter((x) => x !== q)].slice(0, 20) }))
export const removeHistory = (q: string) => update((s) => ({ history: s.history.filter((x) => x !== q) }))
export const clearHistory = () => update(() => ({ history: [] }))
/** 撤销清空：旧记录接在清空后新搜的词后面 */
export const restoreHistory = (old: string[]) => update((s) => ({ history: [...new Set([...s.history, ...old])].slice(0, 20) }))
export const setHotOff = (hotOff: boolean) => update(() => ({ hotOff }))
