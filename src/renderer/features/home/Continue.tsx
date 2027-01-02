/** 顶部一条“接着看”：最近没看完的视频 */
import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { A, api } from '@/lib/api'
import { duration } from '@/lib/format'
import { nav } from '@/lib/nav'
import { Chev, Fold, Img, Skeleton, toast, cx, hang } from '@/ui'
import s from './home.module.css'

interface Row { id: string; at: number; title: string; sub: string; cover: string; progress: number; duration: number; open(): void }
/** gone：移除过的条目 → 当时的观看时间；之后又看了会重新出现 */
interface Saved { collapsed: boolean; gone: Record<string, number> }
const KEY = 'home'
let saved: Saved | null = null

function toRow(h: any): Row | null {
  const p = h.progress, d = h.duration
  if (!(p >= 10) || !d || d < 60 || p / d > .95) return null
  const { bvid, epid, cid, page, part, business } = h.history
  if (business === 'archive' && bvid) return { id: bvid, at: h.view_at, title: h.title, sub: h.videos > 1 ? `P${page} ${part || ''}` : h.author_name, cover: h.cover, progress: p, duration: d, open: () => nav.go('video', { bvid, cid: cid || undefined }) }
  if (business === 'pgc' && epid) return { id: 'ss' + h.kid, at: h.view_at, title: h.title, sub: h.show_title || h.badge, cover: h.cover, progress: p, duration: d, open: () => nav.go('season', { epId: epid }) }
  return null
}
async function load(): Promise<Row[]> {
  const out = new Map<string, Row>()
  let cur: any
  for (let i = 0; i < 3 && out.size < 12; i++) {
    const d: any = await api.get(A + '/x/web-interface/history/cursor', { ps: 20, type: 'archive', max: cur?.max, view_at: cur?.view_at, business: cur?.business })
    for (const h of d?.list ?? []) { const r = toRow(h); if (r && !out.has(r.id)) out.set(r.id, r) }
    if (!d?.list?.length) break
    cur = d.cursor
  }
  return [...out.values()]
}

/** 一行与下面网格同列的小卡片。aside 放在标题行右侧 */
export function ContinueStrip({ cols, aside }: { cols: number; aside?: ReactNode }) {
  const [st, setSt] = useState(saved)
  useEffect(() => { if (!saved) void window.bili.store.get<Saved>(KEY).then((v) => setSt((saved = { collapsed: !!v?.collapsed, gone: v?.gone ?? {} }))) }, [])
  const { data, isPending } = useQuery({ queryKey: ['home', 'continue'], queryFn: load, staleTime: 60e3 })
  const save = (n: Saved) => { saved = n; setSt(n); void window.bili.store.set(KEY, n) }
  const rows = (data ?? []).filter((r) => (st?.gone[r.id] ?? 0) < r.at).slice(0, Math.min(6, cols))
  // 还在取的时候按真实高度占位，到了原地换上
  const pending = !st || isPending
  if (!pending && !rows.length) return aside ? <div className={s.head}>{aside}</div> : null
  const collapsed = !!st?.collapsed
  const grid = { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }
  const remove = (r: Row) => {
    if (!st) return
    const keep = Object.entries(st.gone).sort((a, b) => b[1] - a[1]).slice(0, 199)
    save({ ...st, gone: { ...Object.fromEntries(keep), [r.id]: r.at } })
    toast('已从接着看移除', { action: { label: '撤销', onClick: () => { const gone = { ...saved!.gone }; delete gone[r.id]; save({ ...saved!, gone }) } } })
  }
  return <section aria-label="接着看">
    <div className={s.head}>
      <button type="button" className={s.fold} aria-expanded={!collapsed} disabled={!st} onClick={() => save({ ...st!, collapsed: !collapsed })}>接着看{collapsed && !!rows.length && <span className="num">{rows.length}</span>}<Chev /></button>
      {aside}
    </div>
    {/* 读到上次存的状态之前先按展开占位，读到后直接摆好，不播 */}
    <Fold key={String(!!st)} open={!collapsed}><div className={s.strip} style={grid}>
      {pending ? Array.from({ length: Math.min(6, cols) }, (_, i) => <div key={i} className={s.go}><span className={s.thumb}><Skeleton h="100%" style={{ borderRadius: 'var(--r-md)' }} /></span><span className={s.text}><Skeleton w="90%" /><Skeleton w="50%" style={{ marginTop: 8 }} /></span></div>)
        : rows.map((r) => <div key={r.id} className={s.item} data-plate="row">
          <button type="button" className={s.go} data-lift title={r.title} onClick={r.open}>
            <span className={s.thumb}><Img src={r.cover} w={106} h={60} eager /><i style={{ '--p': (r.progress / r.duration) * 100 + '%' } as React.CSSProperties} /></span>
            <span className={s.text}><b className={cx('clamp2', hang(r.title))}>{r.title}</b><small className="clamp1"><span className="num">剩 {duration(r.duration - r.progress)}</span>{r.sub && <> · {r.sub}</>}</small></span>
          </button>
          <button type="button" className={s.x} aria-label={'从接着看移除 ' + r.title} title="移除" onClick={() => remove(r)}><X size={16} /></button>
        </div>)}
    </div></Fold>
  </section>
}
