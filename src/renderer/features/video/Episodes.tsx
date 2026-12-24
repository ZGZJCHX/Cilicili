import { useEffect, useMemo, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import { BellPlus, BellRing, LocateFixed, Play } from 'lucide-react'
import { A, api } from '@/lib/api'
import { duration } from '@/lib/format'
import { nav } from '@/lib/nav'
import { usePlayer } from '@/lib/player-bus'
import { setSettings, useSettings } from '@/lib/settings'
import { IconButton, SearchInput, Switch, toastError } from '@/ui'
import { needLogin } from './Actions'
import { loadProgress, useProgress } from './progress'
import { patchRelation, prefetch, type Relation, type Row, type Season } from './data'
import { filterRows, shorten } from './rows'
import s from './video.module.css'

const H = { section: 36, ep: 40, page: 40 }
export function Episodes({ rows: all, season, bvid, cid, rel }: { rows: Row[]; season: Season | null; bvid: string; cid: number; rel?: Relation }) {
  const [find, setFind] = useState(''), rows = useMemo(() => filterRows(all, find, !!season), [all, find, season])
  const short = useMemo(() => { const l = all.filter((r) => r.kind === (season ? 'ep' : 'page')) as Exclude<Row, { kind: 'section' }>[], n = shorten(l.map((r) => r.label)); return new Map(l.map((r, i) => [r.key, n[i]])) }, [all, season])
  const box = useRef<HTMLDivElement>(null), picked = useRef(false), lastFind = useRef(''), auto = useSettings((x) => x.autoNext)
  const cur = useMemo(() => { const p = rows.findIndex((r) => r.kind === 'page' && r.cid === cid); return p >= 0 ? p : rows.findIndex((r) => r.kind === 'ep' && r.bvid === bvid) }, [rows, bvid, cid])
  const vz = useVirtualizer({ count: rows.length, getScrollElement: () => box.current, estimateSize: (i) => H[rows[i].kind], getItemKey: (i) => rows[i].key, overscan: 8 })
  const locate = () => { if (cur >= 0) vz.scrollToIndex(cur, { align: 'center' }) }
  // 打开和自动连播时把当前集滚到中间；自己点的那一集就在眼前，列表不跳；搜索时从头看结果
  useEffect(() => {
    loadProgress()
    const f = requestAnimationFrame(() => { 
      if (find !== lastFind.current) { lastFind.current = find; if (find) box.current?.scrollTo({ top: 0 }); else locate() }
      else if (picked.current) { if (cur >= 0) vz.scrollToIndex(cur, { align: 'auto' }) } else if (!find) locate()
      picked.current = false
    })
    return () => cancelAnimationFrame(f)
  }, [cur, rows.length, find])
  const eps = all.filter((r) => r.kind === (season ? 'ep' : 'page')), pos = eps.findIndex((r) => r.kind !== 'section' && (season ? r.bvid === bvid : r.cid === cid)) + 1
  const sub = async () => {
    if (!season || !(await needLogin())) return
    const y = !rel?.season_fav
    patchRelation(bvid, { season_fav: y })
    try { await api.post(A + `/x/v3/fav/season/${y ? 'fav' : 'unfav'}`, { season_id: season.id, platform: 'web' }) } catch (e) { patchRelation(bvid, { season_fav: !y }); toastError(e) }
  }
  return <section className={s.eps}>
    <header><h2 className="clamp1" title={season?.title}>{season?.title ?? '选集'}</h2><span className="num">{pos}/{eps.length}</span><div>
      {season && <IconButton small label={rel?.season_fav ? '取消订阅合集' : '订阅合集'} on={rel?.season_fav} onClick={sub}>{rel?.season_fav ? <BellRing size={16} /> : <BellPlus size={16} />}</IconButton>}
      {all.length > 9 && !find && <IconButton small label="回到正在播放" onClick={locate}><LocateFixed size={16} /></IconButton>}
      <label>自动连播<Switch on={auto} onChange={(v) => void setSettings({ autoNext: v })} label="自动连播" /></label></div></header>
    {eps.length > 100 && <SearchInput live className={s.find} aria-label="在选集里找" placeholder="集名或第几集" onSearch={setFind} />}
    {!rows.length && <p className={s.none}>没有找到“{find}”</p>}
    <div ref={box} className={s.list}><div style={{ height: vz.getTotalSize(), position: 'relative' }}>{vz.getVirtualItems().map((x) => {
      const r = rows[x.index], st = { height: x.size, transform: `translateY(${x.start}px)` }
      if (r.kind === 'section') return <div key={x.key} className={s.sec} style={st}>{r.title}<span className="num">{r.count}</span></div>
      const open = r.kind === 'ep' && r.bvid === bvid, on = x.index === cur
      return <button key={x.key} type="button" className={s.ep} data-kind={r.kind} data-nested={(season && r.kind === 'page') || undefined} aria-current={on || undefined} data-open={open || undefined} style={st} title={r.label}
        onPointerEnter={() => { if (r.bvid !== bvid) void prefetch(r.bvid) }}
        onClick={() => { picked.current = true; nav.replace('video', { bvid: r.bvid, cid: open && r.parts > 1 ? rowsFirst(all, bvid) : r.cid }) }}>
        <span className={s.no}>{on ? <Play size={14} fill="currentColor" /> : season && r.kind === 'page' ? null : <span className="num">{r.no}</span>}</span><span className="clamp1">{short.get(r.key) ?? r.label}</span>
        {r.kind === 'ep' && r.parts > 1 ? <small className="num">{r.parts}P</small> : on ? <Live cid={r.cid} total={r.duration} /> : <Seen cid={r.cid} total={r.duration} />}
      </button>
    })}</div></div>
  </section>
}
const rowsFirst = (rows: Row[], bvid: string) => { const r = rows.find((x) => x.kind === 'page' && x.bvid === bvid); return r && r.kind !== 'section' ? r.cid : undefined }
function Mark({ sec, total }: { sec: number; total: number }) {
  const pct = sec === -1 ? 100 : total ? Math.min(100, (sec / total) * 100) : 0
  return <><small className="num">{sec === -1 ? '已看完' : sec > 0 ? `${duration(sec)} / ${duration(total)}` : duration(total)}</small>{/* 看完的有文字，不再画满格的线，免得像分隔线 */}{pct >= 3 && pct < 100 && <em style={{ '--p': pct / 100 } as React.CSSProperties} />}</>
}
const Seen = ({ cid, total }: { cid: number; total: number }) => <Mark sec={useProgress((x) => x[cid]?.[0] ?? 0)} total={total} />
const Live = ({ cid, total }: { cid: number; total: number }) => <Mark sec={usePlayer((x) => (x.target?.cid === cid ? Math.floor(x.time) : 0))} total={total} />
