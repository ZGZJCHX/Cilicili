import { useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { EyeOff, Pin as PinIcon, PinOff, User } from 'lucide-react'
import { DynamicCard } from '@/features/dynamic/DynamicCard'
import { nav } from '@/lib/nav'
import { usePins, type Pin } from '@/lib/pins'
import type { VideoItem } from '@/lib/types'
import { Skeleton, VideoCard, VideoGrid, type MenuItem } from '@/ui'
import { hideUp, togglePin, useWatched } from './data'
import { SelCtx } from './Reader'
import s from './following.module.css'

/** 针对一个 UP 的操作。inFeed = 在全部关注里，可以只看他或隐藏他 */
export function upMenu(p: Pin, inFeed: boolean): MenuItem[] {
  const pinned = usePins.getState().pins.some((x) => x.mid === p.mid)
  return [
    ...(inFeed ? [{ label: '只看 TA', icon: <User size={16} />, onClick: () => nav.go('following', { mid: p.mid }) }] : []),
    { label: pinned ? '取消固定' : '固定到侧栏', icon: pinned ? <PinOff size={16} /> : <PinIcon size={16} />, onClick: () => togglePin(p) },
    ...(inFeed ? [{ label: '不看 TA 的更新', icon: <EyeOff size={16} />, onClick: () => hideUp(p) }] : []),
  ]
}

/** 视频网格：叠加观看进度，看完的标题退一档 */
export function Videos({ items, inFeed, loading }: { items: VideoItem[]; inFeed?: boolean; loading?: number }) {
  const watched = useWatched()
  return <VideoGrid items={[]} loading={loading}>{items.map((v) => {
    const progress = watched?.[v.bvid]
    const done = progress === -1 || (!!progress && !!v.duration && progress / v.duration > .95)
    return <div key={v.bvid} className={s.video} data-done={done || undefined}><VideoCard v={{ ...v, progress }} menu={inFeed && v.author ? upMenu(v.author as Pin, true) : undefined} /></div>
  })}</VideoGrid>
}

/** 粗估卡片高度，只在还没量到真实高度时用来分列 */
function guess(raw: any, w: number): number {
  const d = raw.modules?.module_dynamic, o = d?.major?.opus
  const text = String(o?.summary?.text ?? d?.desc?.text ?? ''), pics = o?.pics?.length ?? 0
  const lines = Math.min(6, text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil((l.length * 15) / (w - 40))), 0))
  const media = d?.major?.archive ? 126 : pics === 1 ? w * .6 : pics ? Math.ceil(Math.min(9, pics) / 3) * (w / 3) : 0
  return 120 + lines * 24 + media + (raw.orig ? guess(raw.orig, w - 30) : 0)
}
/** again 变了就当场重量一次，不等 ResizeObserver，免得先画出一帧旧的分列 */
export function useWidth(again?: unknown) {
  const ref = useRef<HTMLDivElement>(null), [w, set] = useState(0)
  useLayoutEffect(() => {
    const f = () => { const x = ref.current?.clientWidth; if (x) set(x) }
    f(); const ro = new ResizeObserver(f); ro.observe(ref.current!)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => { const x = ref.current?.clientWidth; if (x) set(x) }, [again])
  return [ref, w] as const
}
const GAP = 16, TWO = 900, THREE = 1400
/** 动态瀑布流。卡片分到哪一列后就不再换列，整页宽时三列，让出阅读栏后两列或一列，加载更多时已有内容不会跳 */
export function Masonry({ items, loading, onRemoved }: { items: any[]; loading?: boolean; onRemoved?(id: string): void }) {
  const selected = useContext(SelCtx), [ref, width] = useWidth(selected)
  const cols = width >= THREE ? 3 : width >= TWO ? 2 : 1, w = Math.min(680, (width - GAP * (cols - 1)) / cols)
  const memo = useRef({ cols: 0, col: new Map<string, number>(), h: new Map<string, number>() })
  const [ro] = useState(() => new ResizeObserver((es) => { for (const e of es) { const id = (e.target as HTMLElement).dataset.id; if (id && e.contentRect.height) memo.current.h.set(id, e.contentRect.height) } }))
  useLayoutEffect(() => { ref.current?.querySelectorAll('[data-id]').forEach((n) => ro.observe(n)); return () => ro.disconnect() }, [items, cols])
  const lists = useMemo(() => {
    const m = memo.current
    if (m.cols !== cols) { m.cols = cols; m.col.clear(); m.h.clear() }
    const sum = Array<number>(cols).fill(0), out: any[][] = sum.map(() => [])
    for (const i of items) {
      let c = m.col.get(i.id_str)
      if (c === undefined) { c = sum.indexOf(Math.min(...sum)); m.col.set(i.id_str, c) }
      sum[c] += (m.h.get(i.id_str) ?? guess(i, w)) + GAP; out[c].push(i)
    }
    return out
  }, [items, cols, width > 0])
  return <div ref={ref} className={s.masonry}>{width > 0 && lists.map((l, c) => <div key={c} className={s.col}>
    {l.map((raw) => <div key={raw.id_str} data-id={raw.id_str} className={s.dyn} data-sel={selected === raw.id_str || undefined} style={{ containIntrinsicSize: `auto ${Math.round(guess(raw, w))}px` }}>
      <DynamicCard raw={raw} onRemoved={onRemoved} /></div>)}
    {loading && [0, 1, 2].map((i) => <DynSkeleton key={i} tall={(i + c) % 2 === 0} />)}
  </div>)}</div>
}
const DynSkeleton = ({ tall }: { tall: boolean }) => <div className={s.dynsk}><div><Skeleton w={40} h={40} style={{ borderRadius: '50%' }} /><div><Skeleton w={120} /><Skeleton w={72} h={12} /></div></div><Skeleton /><Skeleton w="70%" />{tall && <Skeleton h={180} style={{ borderRadius: 'var(--r-in)' }} />}</div>

export const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className={s.section}><h2>{title}</h2>{children}</section>
