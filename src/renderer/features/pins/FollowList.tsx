import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ago } from '@/lib/format'
import { usePins, type Pin } from '@/lib/pins'
import { Avatar, Empty, ErrorState, SearchInput, Select, Skeleton } from '@/ui'
import { useFollows, useRecentActivity, type Follow } from './follows'
import s from './pins.module.css'

type Sort = 'recent' | 'visit' | 'new'
const H = 56
/** 全部关注：搜索、分组、排序，虚拟滚动。点一行切换选中 */
export function FollowList({ selected, onToggle, on, off, bar }: { /** 列表上方的一行，拿到当前列出的 UP */ bar?(rows: Follow[], filtered: boolean): ReactNode; selected: Set<number>; onToggle(p: Pin): void; on: ReactNode; off: ReactNode }) {
  const { data, error, refetch, groups } = useFollows()
  const latest = usePins((x) => x.latest)
  const [q, setQ] = useState(''), [group, setGroup] = useState<number>(NaN), [sort, setSort] = useState<Sort>('recent')
  useRecentActivity(sort === 'recent')
  const rows = useMemo(() => {
    const k = q.toLowerCase()
    const l = (data ?? []).filter((x) => (!k || x.name.toLowerCase().includes(k)) && (Number.isNaN(group) || x.groups.includes(group)))
    return sort === 'visit' ? l : l.sort((a, b) => (sort === 'new' ? b.mtime - a.mtime : (latest[b.mid] ?? 0) - (latest[a.mid] ?? 0)) || a.rank - b.rank)
  }, [data, q, group, sort, latest])
  const box = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, h: 600 })
  useEffect(() => { const e = box.current!; const ro = new ResizeObserver(() => setView((v) => ({ ...v, h: e.clientHeight }))); ro.observe(e); return () => ro.disconnect() }, [])
  useEffect(() => { box.current!.scrollTop = 0 }, [q, group, sort])
  const from = Math.max(0, Math.floor(view.top / H) - 5), to = Math.min(rows.length, Math.ceil((view.top + view.h) / H) + 5)
  return <div className={s.pane}>
    <div className={s.tools}>
      <SearchInput live placeholder="搜索关注的 UP" className={s.search} onSearch={setQ} />
      <Select<string> value={String(group)} options={[{ value: 'NaN', label: '全部分组' }, ...groups.map((g) => ({ value: String(g.id), label: `${g.name} ${g.count}` }))]} onChange={(v) => setGroup(Number(v))} />
      <Select<Sort> value={sort} options={[{ value: 'recent', label: '最近更新' }, { value: 'visit', label: '最常访问' }, { value: 'new', label: '最近关注' }]} onChange={setSort} />
    </div>
    {bar && !!data?.length && bar(rows, !!q || !Number.isNaN(group))}
    <div ref={box} className={s.list} onScroll={(e) => { const top = e.currentTarget.scrollTop; setView((v) => ({ ...v, top })) }}
      onKeyDown={(e) => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; e.preventDefault(); const n = (document.activeElement as HTMLElement)?.[e.key === 'ArrowDown' ? 'nextElementSibling' : 'previousElementSibling'] as HTMLElement | null; n?.focus() }}>
      {error ? <ErrorState error={error} onRetry={() => refetch()} />
        : !data ? Array.from({ length: 9 }, (_, i) => <div key={i} className={s.row}><Skeleton w={36} h={36} style={{ borderRadius: '50%' }} /><Skeleton w={140 + (i % 3) * 30} /></div>)
          : !rows.length ? <Empty title={q ? `没有找到“${q}”` : data.length ? '这个分组里没有 UP' : '还没有关注任何 UP'} />
            : <div style={{ height: rows.length * H, paddingTop: from * H }}>{rows.slice(from, to).map((x) => { const sel = selected.has(x.mid); return <button key={x.mid} type="button" className={s.row} aria-pressed={sel} onClick={() => onToggle({ mid: x.mid, name: x.name, face: x.face })}>
              <Avatar src={x.face} size={36} /><span className={s.who}><b className="clamp1">{x.name}</b><small className="clamp1">{latest[x.mid] ? ago(latest[x.mid]) + '更新' : x.sign}</small></span><span className={s.state}>{sel ? on : off}</span></button> })}</div>}
    </div>
  </div>
}
