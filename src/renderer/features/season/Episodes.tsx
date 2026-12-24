import { useEffect, useRef, useState } from 'react'
import { Check, LayoutGrid, List } from 'lucide-react'
import { Empty, IconButton, Img, SearchInput, Segmented, Select, Switch, Tabs, cx } from '@/ui'
import { cssZoom, setSettings, useSettings } from '@/lib/settings'
import { duration } from '@/lib/format'
import { epId, epName, epTag, findEpisodes, hasNames, ranges, type Episode, type Group } from './data'
import s from './season.module.css'

interface Props { main: Episode[]; extra: Group[]; type: number; cur: number; watched: Set<number>; last?: number; mainTitle: string; status: { updated: string; seen: string }; onPick(e: Episode): void }

export function Episodes({ main, extra, type, cur, watched, last, mainTitle, status, onPick }: Props) {
  const inExtra = extra.some((g) => g.episodes.some((e) => epId(e) === cur))
  const [tab, setTab] = useState<'main' | 'extra'>(inExtra || !main.length ? 'extra' : 'main')
  const [mode, setMode] = useState<'list' | 'num'>(() => (hasNames(main) ? 'list' : 'num'))
  const at = main.findIndex((e) => epId(e) === cur)
  const [seg, setSeg] = useState(at < 0 ? 0 : Math.floor(at / 50))
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (at >= 0) setSeg(Math.floor(at / 50)); else if (inExtra) setTab('extra') }, [cur])
  // 当前集滚进列表可见区域（只滚列表，不滚页面）
  useEffect(() => {
    const b = box.current, el = b?.querySelector<HTMLElement>('[aria-current="true"]')
    if (b && el) b.scrollTop += (el.getBoundingClientRect().top - b.getBoundingClientRect().top) / cssZoom() - b.clientHeight / 2 + el.offsetHeight / 2
  }, [cur, tab, mode, seg, !q])

  const autoNext = useSettings((x) => x.autoNext)
  const rs = ranges(main)
  const found = q ? findEpisodes(main, q) : null
  const shown = found ? found.slice(0, 100) : main.slice(seg * 50, seg * 50 + 50)
  const seen = (e: Episode) => watched.has(epId(e)) && epId(e) !== cur
  const row = (e: Episode) => {
    const tag = epTag(e)
    return <button key={epId(e)} className={s.epRow} aria-current={epId(e) === cur} data-seen={seen(e) || undefined} onClick={() => onPick(e)} title={e.show_title || e.long_title || e.title}>
      <span className={s.thumb}><Img src={e.cover} w={112} h={63} />{!!e.duration && <i className="num">{duration(e.duration / 1000)}</i>}</span>
      <span className={s.epText}>
        <b className="clamp2">{e.long_title ? `${epName(e, type)}　${e.long_title}` : epName(e, type)}</b>
        <small>
          {epId(e) === cur ? <em className={s.now}>正在看</em> : epId(e) === last ? <em className={s.now}>上次看到</em> : seen(e) ? <em><Check size={12} />看过</em> : null}
          {tag && <em className={s.tag} data-kind={tag.kind}>{tag.text}</em>}
        </small>
      </span>
    </button>
  }
  const cell = (e: Episode) => {
    const tag = epTag(e)
    return <button key={epId(e)} className={s.cell} aria-current={epId(e) === cur} data-seen={seen(e) || undefined} data-last={epId(e) === last || undefined} data-limited={!!e.rights?.area_limit || undefined} onClick={() => onPick(e)} title={[epName(e, type), e.long_title, tag?.text, epId(e) === last ? '上次看到' : seen(e) ? '看过' : ''].filter(Boolean).join(' · ')}>
      <span className="clamp1">{e.title}</span>{tag && !e.rights?.area_limit && <i data-kind={tag.kind}>{tag.text}</i>}
    </button>
  }
  return <section className={s.panel}>
    <header className={s.panelHead}>
      {main.length && extra.length
        ? <Tabs value={tab} onChange={(v) => setTab(v)} options={[{ value: 'main', label: mainTitle, count: main.length }, { value: 'extra', label: '预告花絮' }]} />
        : <h2>{main.length ? mainTitle : '预告花絮'}{main.length > 1 && <small className="num">{main.length}</small>}</h2>}
      <i />
      {main.length > 1 && <label className={s.auto}>自动连播<Switch label="自动播放下一集" on={autoNext} onChange={(v) => void setSettings({ autoNext: v })} /></label>}
      {tab === 'main' && main.length > 1 && <IconButton small label={mode === 'list' ? '只看集数' : '看封面和标题'} onClick={() => setMode(mode === 'list' ? 'num' : 'list')}>{mode === 'list' ? <LayoutGrid size={16} /> : <List size={16} />}</IconButton>}
    </header>
    {(status.updated || status.seen) && <p className={cx(s.progress, 'num')}>{status.updated && <span>{status.updated}</span>}{status.seen && <span>{status.seen}</span>}</p>}
    {tab === 'main' && rs.length > 1 && <div className={s.segs}>{q ? null : rs.length <= 4
      ? <Segmented value={seg} onChange={(v) => setSeg(v)} options={rs.map((r, i) => ({ value: i, label: r.label }))} />
      : <Select label="分段" value={seg} onChange={(v) => setSeg(v)} options={rs.map((r, i) => ({ value: i, label: r.label }))} />}{main.length > 100 && <SearchInput className={s.find} live placeholder="集数或集名" aria-label="找某一集" onSearch={setQ} />}</div>}
    <div ref={box} className={cx(s.eps, 'num')}>
      {tab === 'main'
        ? !shown.length ? <Empty small title="没有找到这一集" /> : mode === 'list' ? shown.map(row) : <div className={s.cells}>{shown.map(cell)}</div>
        : extra.map((g) => <div key={g.title}><h3 className={s.group}>{g.title}</h3>{g.episodes.map(row)}</div>)}
    </div>
  </section>
}
