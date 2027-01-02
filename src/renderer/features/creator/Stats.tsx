import { Activity, useRef, useState, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { nav } from '@/lib/nav'
import { Button, Page, Segmented, Tabs, useSlot } from '@/ui'
import { BarList, LineChart, ShareBar } from '@/features/charts'
import { METRICS, conclude, day, fullDay, hasSurvey, logDate, nameOf, saveCsv, trimHead, useGraph, useNum, useSource, useSurvey, type Metric, type PlayFrom } from './data'
import { Load, Metrics, Panel, Read } from './parts'
import ArchiveData from './ArchiveData'
import FansData from './FansData'
import s from './creator.module.css'

type View = 'all' | 'arc' | 'fans'
export default function Data({ bvid }: { bvid?: string }) {
  const [v, setV] = useState<View>(bvid ? 'arc' : 'all')
  const [was, setWas] = useState(bvid)
  const [arc, setArc] = useState(bvid)
  if (was !== bvid) { setWas(bvid); if (bvid) { setArc(bvid); setV('arc') } }
  // 看过的留在后台：时间段、指标和滚动位置切回来都还在
  const seen = useRef(new Set<View>())
  seen.current.add(v)
  const [views, tabs] = useSlot(<Tabs value={v} onChange={(x) => { setV(x); nav.replace('creator', { tab: 'data', bvid: x === 'arc' ? arc : undefined }) }} options={[{ value: 'all', label: '全部稿件' }, { value: 'arc', label: '单个稿件' }, { value: 'fans', label: '粉丝' }]} />)
  const show: Record<View, ReactNode> = { all: <All views={views} />, arc: <ArchiveData bvid={arc} views={views} />, fans: <FansData views={views} /> }
  return <>{[...seen.current].map((k) => <Activity key={k} mode={k === v ? 'visible' : 'hidden'}><div className={s.tab}><Page><div className={s.box}>{show[k]}</div></Page></div></Activity>)}{tabs}</>
}

const RANGE = [{ value: -1, label: '昨日' }, { value: 0, label: '近 7 天' }, { value: 1, label: '近 30 天' }, { value: 2, label: '近 90 天' }, { value: 3, label: '累计' }]
const DAYS: Record<number, number> = { [-1]: 7, 0: 7, 1: 30, 2: 90, 3: 90 }
const BEFORE: Record<number, string> = { [-1]: '前一天', 0: '前 7 天', 1: '前 30 天', 2: '前 90 天' }
export const fromParts = (p: PlayFrom) => [{ label: '手机', value: p.new_mobile }, { label: '电脑', value: p.new_pc }, { label: '电视', value: p.new_ott }, { label: '手机网页', value: p.new_h5 }, { label: '其他', value: p.new_others }]

function All({ views }: { views: ReactNode }) {
  const [period, setPeriod] = useState(0), [m, setM] = useState<Metric>('play')
  const num = useNum(period), graph = useGraph(), source = useSource(), survey = useSurvey(m)
  const days = DAYS[period], list = (k: Metric) => (graph.data?.data_tendency[k] ?? []).slice(-days)
  /** 上一周期全是 0（刚开始投稿），逐项写"比 0 多"没有意义 */
  const fresh = period < 3 && !!num.data && METRICS.every((x) => !num.data![`${x.key}_last`])
  /** 空间访客没有累计值，接口给的是 0 */
  const noTotal = (k: Metric) => period === 3 && k === 'visitor' && !num.data?.visitor
  const csv = () => {
    const t = list('play'), at = Object.fromEntries(METRICS.map((x) => [x.key, new Map(list(x.key).map((p) => [p.date_key, p]))]))
    saveCsv(`稿件数据 近${days}天 截至${logDate(num.data?.log_date)}`, [['日期', ...METRICS.map((x) => x.name), '粉丝播放'], ...t.map((p) => [fullDay(p.date_key), ...METRICS.map((x) => at[x.key].get(p.date_key)?.total_inc), p.sub_total_inc])])
  }
  const { pts, from } = trimHead(list(m)), fans = pts.some((p) => p.sub_total_inc)
  const span = RANGE.find((x) => x.value === period)!.label, d = num.isPlaceholderData ? undefined : num.data
  return <>
    <div className={s.bar}>{views}<span className={s.date}>{num.data && `截至 ${logDate(num.data.log_date)}，每天 12 点更新`}</span><Button icon={<Download size={16} />} disabled={!graph.data} onClick={csv}>导出 CSV</Button></div>
    <div className={s.over} data-wide>
      <div className={s.main}><Panel className={s.trend} title="走势" side={<Segmented<number> value={period} onChange={setPeriod} options={RANGE} />}>
        <Metrics q={num} main={['play', 'fan', 'comment']} rest={['visitor', 'like', 'fav', 'coin', 'dm', 'share']} names={nameOf} before={BEFORE[period]} on={m} onPick={setM} none={(k) => (noTotal(k) ? '没有累计' : undefined)} />
        <Load q={graph} h={320}>{() => <>
          <Read note={[from && `${day(from)} 起有数据`, fresh && `${BEFORE[period]}没有数据可比`].filter(Boolean).join('，')}>{noTotal(m) ? conclude({ span: '近 90 天', name: nameOf(m), pts }) : conclude({ span, name: nameOf(m), now: d?.[m] ?? (period === 3 || period === -1 ? num.data?.[m] : undefined), last: fresh || period === 3 ? undefined : d?.[`${m}_last`], before: BEFORE[period], pts, scope: period === -1 ? '近 7 天里 ' : period === 3 ? '近 90 天里 ' : undefined })}</Read>
          <LineChart height={250} area labels={pts.map((p) => day(p.date_key))} series={[{ name: '全部', values: pts.map((p) => p.total_inc ?? null) }, ...(fans ? [{ name: '来自粉丝', values: pts.map((p) => p.sub_total_inc ?? null) }] : [])]} />
        </>}</Load>
      </Panel></div>
      <aside className={s.side}>
        <Panel title={`昨天各稿件的${hasSurvey(m) ? nameOf(m) : '播放'}`}>{hasSurvey(m) ? <Rank q={survey} /> : <PlayRank />}</Panel>
        <Panel title="播放来源" sub="累计"><Load q={source} h={150}>{(d) => <ShareBar parts={fromParts(d.play_proportion)} />}</Load></Panel>
        <Panel title="谁在看" sub="累计"><Load q={source} h={70}>{(d) => <ShareBar parts={[{ label: '非粉丝', value: d.audience_proportion.guest }, { label: '粉丝', value: d.audience_proportion.fans }]} />}</Load></Panel>
      </aside>
    </div>
  </>
}
const PlayRank = () => <Rank q={useSurvey('play')} />
function Rank({ q }: { q: ReturnType<typeof useSurvey> }) {
  return <Load q={q} h={150}>{(d) => <BarList rows={(d.arc_inc ?? []).filter((x) => x.incr > 0).slice(0, 8).map((x) => ({ label: x.title, value: x.incr }))} format={(n) => '+' + n.toLocaleString()} />}</Load>
}
