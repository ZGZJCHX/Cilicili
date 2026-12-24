import { useState, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { Avatar, Button, Empty, ErrorState, Segmented, Skeleton, toastError } from '@/ui'
import { nav } from '@/lib/nav'
import { BarList, LineChart } from '@/features/charts'
import { conclude, day, fansGraph, fullDay, logDate, saveCsv, useFansGraph, useFansNum, useFansRank, useFansSource, usePortrayal, type FanKind, type FanUser, type Hour } from './data'
import { Diff, Load, Panel, Read, Tile } from './parts'
import { People } from './people'
import s from './creator.module.css'

const KINDS: { key: FanKind; name: string }[] = [{ key: 'total', name: '粉丝总数' }, { key: 'follow', name: '新增关注' }, { key: 'unfollow', name: '取消关注' }, { key: 'active', name: '活跃粉丝' }]
const DAYS: Record<number, number> = { [-1]: 7, 0: 7, 1: 30, 2: 90 }
export default function FansData({ views }: { views: ReactNode }) {
  const qc = useQueryClient()
  const [period, setPeriod] = useState(1), [pick, setKind] = useState<FanKind>('total'), [who, setWho] = useState<'total' | 'follow' | 'unfollow'>('total')
  const kind = pick === 'active' && period === 2 ? 'total' : pick // 90 天没有活跃曲线
  const num = useFansNum(period), graph = useFansGraph(period, kind), por = usePortrayal(who), src = useFansSource(), rank = useFansRank()
  const [busy, setBusy] = useState(false)
  const csv = async () => {
    setBusy(true)
    try {
      const ks = KINDS.filter((k) => k.key !== 'active' || period !== 2), r = await Promise.all(ks.map((k) => qc.fetchQuery(fansGraph(period, k.key))))
      const at = r.map((g) => new Map((g.list ?? []).map((x) => [x.date, x.fans_total_inc])))
      saveCsv(`粉丝数据 近${DAYS[period]}天 截至${logDate(num.data?.log_date)}`, [['日期', ...ks.map((k) => k.name)], ...(r[0].list ?? []).map((x) => [fullDay(x.date), ...at.map((m) => m.get(x.date))])])
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  const list = graph.data?.list ?? []
  const name = KINDS.find((k) => k.key === kind)!.name, span = period < 0 ? '昨日' : `近 ${DAYS[period]} 天`, before = period < 0 ? '前一天' : `前 ${DAYS[period]} 天`
  // 换时间段时旧数还在，先不写结论，免得数字和说法对不上
  const say = () => {
    const d = num.data
    if (!d || num.isPlaceholderData || graph.isPlaceholderData) return ' '
    if (kind === 'total') { const n = d.follow_num - d.unfollow_num; return `${span}${n < 0 ? '净减' : '净增'} ${Math.abs(n)} 个粉丝，现在共 ${d.total_num.toLocaleString('zh-CN')} 个` }
    const pts = list.map((x) => ({ date_key: x.date, total_inc: x.fans_total_inc }))
    // 活跃粉丝是去重人数，每天的不能相加
    return conclude({ span, name, now: d[`${kind}_num`], pts, scope: period < 0 ? '近 7 天里 ' : undefined })
  }
  return <>
    <div className={s.bar}>{views}<span className={s.date}>{num.data && `截至 ${logDate(num.data.log_date)}，每天 12 点更新`}</span><Button busy={busy} icon={<Download size={16} />} onClick={csv}>导出 CSV</Button></div>
    <div className={s.over} data-wide>
      <div className={s.main}><Panel className={s.trend} title="走势" side={<Segmented<number> value={period} onChange={setPeriod} options={[{ value: -1, label: '昨日' }, { value: 0, label: '近 7 天' }, { value: 1, label: '近 30 天' }, { value: 2, label: '近 90 天' }]} />}>
        {num.error && !num.data ? <ErrorState small error={num.error} onRetry={() => num.refetch()} /> : <div className={s.metrics} data-stale={num.isPlaceholderData || undefined}><div data-four>{KINDS.map((k) => { const d = num.data; if (!d) return <Skeleton key={k.key} h={88} style={{ borderRadius: 'var(--r-md)' }} />; const c = d[`chain_${k.key}_num`]; return <Tile key={k.key} big name={k.name} value={d[`${k.key}_num`]?.toLocaleString('zh-CN') ?? null} on={kind === k.key} onClick={k.key === 'active' && period === 2 ? undefined : () => setKind(k.key)}>{c ? <><span>较{before}</span><Diff dir={Math.sign(c) as 1} good={k.key === 'unfollow' ? c < 0 : c > 0}>{(c > 0 ? '+' : '−') + Math.round(Math.abs(c) / 100)}%</Diff></> : /* 环比为 0 多半是上期没数据，不说"持平" */ k.key === 'active' && d.total_num > 0 ? `占粉丝的 ${Math.min(100, Math.round((d.active_num / d.total_num) * 100))}%` : ''}</Tile> })}</div></div>}
        <Load q={graph} h={286}>{() => <><Read note={list.some((x) => x.arc_list?.length) && '三角是发稿的日子'}>{say()}</Read><LineChart area height={250} labels={list.map((x) => day(x.date))} series={[{ name: kind === 'total' ? name : '每日' + name, values: list.map((x) => x.fans_total_inc ?? null) }]} marks={list.flatMap((x, index) => (x.arc_list ?? []).slice(0, 1).map((a) => ({ index, label: '发布 ' + a.title })))} /></>}</Load>
      </Panel></div>
      <aside className={s.side}>
        <Panel title="最常来的粉丝"><Load q={rank} h={240}>{(r) => <Top rows={[['看得最多', r.video_play], ['互动最多', r.video_act], ['动态互动最多', r.dynamic_act]]} />}</Load></Panel>
        <Panel title="从哪里关注的"><Load q={src} h={120}>{(x) => <BarList rows={([['video', '视频'], ['article', '专栏'], ['space', '个人空间'], ['live', '直播'], ['search', '搜索'], ['recommend', '推荐'], ['other', '其他']] as const).map(([k, label]) => ({ label, value: x[k] ?? 0 })).filter((r) => r.value > 0).sort((a, b) => b.value - a.value)} />}</Load></Panel>
      </aside>
    </div>
    <div className={s.sect}><h2 className={s.h2}>画像</h2><Segmented<"total" | "follow" | "unfollow"> value={who} onChange={setWho} options={[{ value: 'total', label: '全部粉丝' }, { value: 'follow', label: '新增粉丝' }, { value: 'unfollow', label: '取关的人' }]} /></div>
    <Load q={por} h={260}>{(d) => <div className={s.cols}>
      <People gender={d.fans_gender} age={d.fans_age} area={d.viewer_area} tags={d.viewer_ty} tagTitle="兴趣" stack />
      <Panel title="什么时候在线" sub="一天里的分布"><Hours own={d.fans_activity ?? []} peer={d.peer_fans_activity ?? []} /></Panel>
    </div>}</Load>
  </>
}
/** 粉丝和同类数量级差很多，各自换成占全天的比例再比 */
function Hours({ own, peer }: { own: Hour[]; peer: Hour[] }) {
  const norm = (l: Hour[]) => { const sum = l.reduce((a, x) => a + x.total_inc, 0), m = new Map(l.map((x) => [x.hour_key, x.total_inc])); return sum ? Array.from({ length: 24 }, (_, h) => ((m.get(h) ?? 0) / sum) * 100) : [] }
  const a = norm(own), b = norm(peer)
  return <LineChart height={210} labels={a.length ? Array.from({ length: 24 }, (_, h) => h + ' 点') : []} format={(n) => +n.toFixed(1) + '%'} series={[{ name: '我的粉丝', values: a }, ...(b.length ? [{ name: '同类 UP 主', values: b, dashed: true }] : [])]} />
}
function Top({ rows }: { rows: [string, FanUser[] | null][] }) {
  const l = rows.filter((x) => x[1]?.length)
  if (!l.length) return <Empty small title="还没有排行" />
  return <div className={s.top}>{l.map(([name, us]) => <div key={name}><h4>{name}</h4><div>{us!.slice(0, 6).map((u) => <button type="button" key={u.mid} title={u.uname} onClick={() => nav.go('space', { mid: u.mid })}><Avatar src={u.photo} size={32} name={u.uname} /><span className="clamp1">{u.uname}</span></button>)}</div></div>)}</div>
}
