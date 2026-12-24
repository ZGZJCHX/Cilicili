import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Ban, Shield, ShieldOff, Trash2 } from 'lucide-react'
import { A, M, api } from '@/lib/api'
import { ago, count, dateTime, duration } from '@/lib/format'
import { nav } from '@/lib/nav'
import { Button, Empty, ErrorState, IconButton, Img, LoadMore, SearchInput, Select, Skeleton, confirm, toast, toastError, cx } from '@/ui'
import { block, typing, useArcs, useBvid } from './data'
import { Rail, RailSelect } from './Rail'
import s from './cc.module.css'

interface D { id: string; oid: string; bvid: string; mid: number; uname: string; msg: string; progress: number; mode: number; color: string; prot: boolean; ctime: number; like: number; title: string; part: string; cover: string; gone?: boolean }
const conv = (d: any): D => ({
  id: String(d.id_str), oid: String(d.oid), bvid: d.bvid, mid: Number(d.mid), uname: d.uname, msg: d.msg, progress: d.progress ?? 0, mode: d.mode, color: d.color,
  prot: String(d.attrs ?? '').split(',').includes('1'), ctime: d.ctime, like: d.like_count ?? 0, title: d.title ?? '', part: d.p_title ?? '', cover: d.cover ?? '',
})
interface Page { items: D[]; pn: number; total: number; more: boolean }
type Sort = 'ctime' | 'progress'

const open = (d: D) => nav.go('video', { bvid: d.bvid, cid: Number(d.oid), t: Math.floor(d.progress / 1000) })
interface Acts { select(id: string, range: boolean): void; remove(d: D, near?: HTMLElement): void; protect(d: D): void; block(d: D): void; only(bvid: string): void }

const Row = memo(function Row({ d, recent, active, selected, a }: { d: D; recent: boolean; active: boolean; selected: boolean; a: Acts }) {
  const tint = d.color && d.color.toLowerCase() !== 'ffffff' ? '#' + d.color.padStart(6, '0') : undefined
  return <div role="row" className={s.tr} data-id={d.id} data-active={active || undefined} data-selected={selected || undefined} data-recent={recent || undefined} onClick={(e) => { if (!(e.target as HTMLElement).closest('button,input')) a.select(d.id, e.shiftKey) }}>
    <input type="checkbox" aria-label="选中这条弹幕" checked={selected} onChange={(e) => a.select(d.id, (e.nativeEvent as MouseEvent).shiftKey)} />
    <button type="button" className={cx(s.at, 'num')} title="打开视频到这里" onClick={() => open(d)}>{duration(d.progress / 1000)}</button>
    <span className={s.msg} title={d.msg}>{tint && <i style={{ background: tint }} title="彩色弹幕" />}{d.mode === 5 && <em>顶部</em>}{d.mode === 4 && <em>底部</em>}<span className="clamp1">{d.msg}</span>{d.prot && <em data-kind="prot">已保护</em>}</span>
    <button type="button" className={cx(s.user, 'clamp1')} onClick={() => nav.go('space', { mid: d.mid })}>{d.uname}</button>
    {recent && <button type="button" className={s.from} title={`只看这个稿件：${d.title}`} onClick={() => a.only(d.bvid)}>{d.cover && <Img src={d.cover} w={48} h={27} className={s.fromCover} />}<span className="clamp1">{d.part && d.part !== d.title ? `${d.title} · ${d.part}` : d.title}</span></button>}
    <time className="num" title={dateTime(d.ctime)}>{ago(d.ctime)}</time>
    <span className={cx(s.likes, 'num')}>{d.like ? count(d.like) : ''}</span>
    <span className={s.rowActs}>
      <IconButton small label={d.prot ? '取消保护' : '保护'} onClick={() => a.protect(d)}>{d.prot ? <ShieldOff size={16} /> : <Shield size={16} />}</IconButton>
      <IconButton small data-del label="删除" onClick={(e) => a.remove(d, e.currentTarget)}><Trash2 size={16} /></IconButton>
      <IconButton small label="拉黑发送者" onClick={() => a.block(d)}><Ban size={16} /></IconButton>
    </span>
  </div>
})

export function Danmaku({ bvid: prop }: { bvid?: string }) {
  const arcs = useArcs()
  const [bvid, pick] = useBvid(prop, 'danmaku')
  const [cidPick, setCid] = useState<{ bvid?: string; cid: number }>({ cid: 0 })
  const [sort, setSort] = useState<Sort>('ctime')
  const [asc, setAsc] = useState(false)
  const [kw, setKw] = useState('')
  const [sel, setSel] = useState<Set<string>>(() => new Set())
  const [cur, setCur] = useState('')

  const info = useQuery({
    queryKey: ['cc', 'parts', bvid], enabled: !!bvid, staleTime: 10 * 60e3,
    queryFn: async () => {
      const aid = arcs.arcs.find((a) => a.bvid === bvid)?.aid ?? (await api.get(A + '/x/web-interface/view', { bvid })).aid
      const d = await api.get(M + '/x/web/archive/parts', { aid }, { referer: M + '/' })
      return (d.part_list ?? []) as { cid: number; part_name: string }[]
    },
  })
  const parts = info.data ?? []
  const cid = bvid ? ((cidPick.bvid === bvid && cidPick.cid) || parts[0]?.cid) : 0
  const recent = !bvid

  const key = ['cc', 'dm', recent ? 'recent' : cid ?? 0, recent ? '' : `${sort}|${asc}|${kw}`]
  const q = useInfiniteQuery({
    queryKey: key, enabled: recent || !!cid, initialPageParam: 1, staleTime: 5 * 60e3,
    queryFn: async ({ pageParam }): Promise<Page> => {
      const d = recent ? await api.get(A + '/x/v2/dm/recent', { pn: pageParam, ps: 100 })
        : await api.get(A + '/x/v2/dm/search', { oid: cid, type: 1, order: sort, sort: asc ? 'asc' : 'desc', pn: pageParam, ps: 100, keyword: kw || undefined, cp_filter: false })
      const items: D[] = (d.result ?? []).map(conv)
      return { items, pn: pageParam, total: d.page.total, more: items.length > 0 && pageParam * d.page.size < d.page.total }
    },
    getNextPageParam: (l) => (l.more ? l.pn + 1 : undefined),
  })
  const list = useMemo(() => {
    const seen = new Set<string>()
    const l = (q.data?.pages.flatMap((p) => p.items) ?? []).filter((d) => !d.gone && !seen.has(d.id) && !!seen.add(d.id))
    // "最近弹幕"接口只能按发送时间取，其余排序在已加载的里面排
    if (recent && (sort !== 'ctime' || asc)) l.sort((a, b) => (a[sort] - b[sort]) * (asc ? 1 : -1))
    return l
  }, [q.data, recent, sort, asc])
  const total = q.data?.pages[0]?.total ?? 0
  const chosen = list.filter((d) => sel.has(d.id))

  const filterKey = key.join('|')
  const [seenKey, setSeenKey] = useState(filterKey)
  if (seenKey !== filterKey) { setSeenKey(filterKey); setSel(new Set()); setCur('') }

  const qc = useQueryClient()
  const patch = (ids: Set<string>, p: Partial<D>) => qc.setQueryData<InfiniteData<Page>>(key, (d) => d && { ...d, pages: d.pages.map((g) => ({ ...g, items: g.items.map((x) => (ids.has(x.id) ? { ...x, ...p } : x)) })) })
  /** state：1 删除 2 保护 3 取消保护。接口要求按分P分组 */
  async function setState(ds: D[], state: 1 | 2 | 3, near?: HTMLElement) {
    if (state === 1 && !(await confirm({ title: ds.length > 1 ? `删除这 ${ds.length} 条弹幕？` : '删除这条弹幕？', body: ds.length === 1 ? ds[0].msg : '删除后不能恢复。', ok: '删除', danger: true, near }))) return
    if (state === 1) {
      const gone = new Set(ds.map((d) => d.id)), i = list.findIndex((d) => d.id === cur)
      if (i >= 0 && gone.has(cur)) setCur((list.slice(i + 1).find((d) => !gone.has(d.id)) ?? list.slice(0, i).reverse().find((d) => !gone.has(d.id)))?.id ?? '')
    }
    const now = (ids: Set<string>, undo: boolean) => patch(ids, state === 1 ? { gone: !undo } : { prot: (state === 2) !== undo })
    now(new Set(ds.map((d) => d.id)), false)
    setSel(new Set())
    let done = 0
    for (const oid of new Set(ds.map((d) => d.oid))) {
      const g = ds.filter((d) => d.oid === oid)
      try { await api.post(A + '/x/v2/dm/edit/state', { type: 1, oid, dmids: g.map((d) => d.id).join(), state }); done += g.length } catch (e) { now(new Set(g.map((d) => d.id)), true); toastError(e) }
    }
    if (done) toast(`${['已删除', '已保护', '已取消保护'][state - 1]}${done > 1 ? ` ${done} 条` : ''}`)
  }

  const anchor = useRef('')
  const latest = useRef<Acts>(null!)
  latest.current = {
    select(id, range) {
      setCur(id)
      setSel((old) => {
        const n = new Set(old), on = !old.has(id)
        const i = list.findIndex((x) => x.id === id), j = list.findIndex((x) => x.id === anchor.current)
        for (const x of range && j >= 0 ? list.slice(Math.min(i, j), Math.max(i, j) + 1).map((d) => d.id) : [id]) on ? n.add(x) : n.delete(x)
        return n
      })
      anchor.current = id
    },
    remove: (d, near) => void setState([d], 1, near),
    protect: (d) => void setState([d], d.prot ? 3 : 2),
    block: (d) => void block(d.mid, d.uname),
    only: (v) => pick(v),
  }
  const acts = useMemo(() => new Proxy({} as Acts, { get: (_t, k: keyof Acts) => (...args: any[]) => (latest.current[k] as any)(...args) }), [])

  const root = useRef<HTMLDivElement>(null)
  const keys = useRef<(e: KeyboardEvent) => void>(null!)
  const rowEl = (id: string) => root.current?.querySelector<HTMLElement>(`[data-id="${id}"]`)
  keys.current = (e) => {
    if (typing(e) || !root.current?.offsetParent) return
    const k = e.key.toLowerCase(), i = list.findIndex((d) => d.id === cur), d = list[i]
    if (k === 'j' || k === 'k') {
      e.preventDefault()
      const n = list[i < 0 ? 0 : Math.max(0, Math.min(list.length - 1, i + (k === 'j' ? 1 : -1)))]
      if (n) { setCur(n.id); rowEl(n.id)?.scrollIntoView({ block: 'nearest' }) }
    } else if (d && k === 'x') { e.preventDefault(); acts.select(d.id, e.shiftKey) }
    else if (d && k === 'o') { e.preventDefault(); open(d) }
    else if (d && k === 'p') { e.preventDefault(); acts.protect(d) }
    else if (k === 'delete' && chosen.length) { e.preventDefault(); void setState(chosen, 1) }
    else if (d && k === 'delete') { e.preventDefault(); acts.remove(d, rowEl(d.id)?.querySelector<HTMLElement>('[data-del]') ?? undefined) }
    else if (k === 'escape' && chosen.length) { e.preventDefault(); setSel(new Set()) }
  }
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])

  const toggle = (v: Sort) => { if (sort === v) setAsc(!asc); else { setSort(v); setAsc(v === 'progress') } }
  const Arrow = asc ? ArrowUp : ArrowDown
  const head = (v: Sort, label: string) => <button type="button" role="columnheader" aria-sort={sort === v ? (asc ? 'ascending' : 'descending') : 'none'} onClick={() => toggle(v)}>{label}{sort === v && <Arrow size={14} />}</button>
  const railProps = { ...arcs, bvid, onPick: pick, kind: 'danmaku' as const }
  const pending = q.isPending && !info.error
  return <div ref={root} className={s.wrap}>
    <div className={s.layout}>
      <Rail {...railProps} />
      <div className={s.main}>
        <div className={cx(s.status, s.bar)}>
          <RailSelect {...railProps} />
          {!recent && parts.length > 1 && <Select label="分P" value={cid!} options={parts.map((p, i) => ({ value: p.cid, label: `P${i + 1} ${p.part_name}`.slice(0, 32) }))} onChange={(v) => setCid({ bvid, cid: v })} />}
          {chosen.length ? <>
            <span>已选 <b className="num">{chosen.length}</b> 条</span>
            <Button kind="danger" icon={<Trash2 size={16} />} onClick={() => setState(chosen, 1)}>删除</Button>
            <Button icon={<Shield size={16} />} onClick={() => setState(chosen, 2)}>保护</Button>
            <Button kind="ghost" onClick={() => setState(chosen, 3)}>取消保护</Button>
            <Button kind="ghost" onClick={() => setSel(new Set())}>取消选择</Button>
          </> : <>
            <span className="num">{pending ? '' : recent ? `最近弹幕 ${total} 条` : `共 ${total} 条`}</span>
            <span className={s.keys}><span><kbd>J</kbd><kbd>K</kbd>上下</span><span><kbd>O</kbd>打开</span><span><kbd>P</kbd>保护</span><span><kbd>X</kbd>选中</span><span><kbd>Del</kbd>删除</span></span>
            {recent ? <SearchInput key="none" className={s.search} disabled placeholder="选稿件后可搜索" onSearch={setKw} /> : <SearchInput key={bvid} className={s.search} placeholder="搜弹幕内容" defaultValue={kw} onSearch={setKw} />}
          </>}
        </div>
        <div role="table" className={s.table} data-picking={chosen.length ? true : undefined}>
          <div role="row" className={s.th} data-recent={recent || undefined}>
            <input type="checkbox" aria-label="全选已加载" checked={!!list.length && chosen.length === list.length} onChange={(e) => setSel(e.target.checked ? new Set(list.map((d) => d.id)) : new Set())} />
            {head('progress', '时间点')}<span>弹幕</span><span>发送者</span>{recent && <span className={s.from}>稿件</span>}{head('ctime', '发送时间')}<span className={s.likes}>点赞</span><span />
          </div>
          {pending ? Array.from({ length: 14 }, (_, i) => <div key={i} className={s.tr}><span /><Skeleton w={40} /><Skeleton w={`${30 + ((i * 37) % 55)}%`} /></div>)
            : info.error ? <ErrorState error={info.error} onRetry={() => info.refetch()} />
              : q.error && !list.length ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
                : <>
                  {list.map((d) => <Row key={d.id} d={d} recent={recent} active={cur === d.id} selected={sel.has(d.id)} a={acts} />)}
                  {!list.length ? <Empty title={kw ? '没有搜到弹幕' : '还没有弹幕'}>{kw && <p>换个词试试，或者清空搜索。</p>}</Empty>
                    : <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : null} onLoad={() => q.fetchNextPage()} />}
                </>}
        </div>
      </div>
    </div>
  </div>
}
