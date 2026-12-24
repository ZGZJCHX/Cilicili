import { useEffect, useState, type ReactNode } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { ArrowLeftRight, Download, MessageSquare, Play } from 'lucide-react'
import { ago, dateTime, duration } from '@/lib/format'
import { nav } from '@/lib/nav'
import { Button, Dialog, Empty, ErrorState, Img, LoadMore, Segmented, Select, Skeleton, cx, hang } from '@/ui'
import { LineChart, ShareBar } from '@/features/charts'
import { ARC_METRICS, above, alignPeer, arcStat, beats, conclude, day, getArchives, hour, logDate, nameOf, num, rate, saveCsv, useArcCompare, useArcOverview, useArcTrend, useArcView, useFirstArchives, usePlayAnalyze, useQuit, useRealtime, useShots, type ArcCompare, type ArcMetric, type ArcView, type Shots } from './data'
import { Delta, Load, Panel, Read, Tile } from './parts'
import { People } from './people'
import { fromParts } from './Stats'
import s from './creator.module.css'

export default function ArchiveData({ bvid, views }: { bvid?: string; views: ReactNode }) {
  const first = useFirstArchives(), id = bvid ?? first.data?.list?.[0]?.bvid, view = useArcView(id)
  const [pick, setPick] = useState(false)
  if (!id && first.data) return <><div className={s.bar}>{views}</div><Empty title="还没有投过稿"><p>稿件发布后，这里会显示它的播放、完播和观众。</p><Button onClick={() => nav.replace('creator', { tab: 'upload' })}>去投稿</Button></Empty></>
  const err = view.error ?? (id ? null : first.error)
  return <>
    <div className={s.bar}>{views}{(first.data?.pager.total ?? 0) > 1 && <Button icon={<ArrowLeftRight size={16} />} onClick={() => setPick(true)}>换一个稿件</Button>}</div>
    {err && !view.data ? <ErrorState error={err} onRetry={() => { void first.refetch(); if (id) void view.refetch() }} /> : view.data ? <One key={view.data.bvid} v={view.data} /> : <div className={s.wait}><Skeleton h={120} style={{ borderRadius: 'var(--r-in)' }} /><Skeleton h={110} style={{ borderRadius: 'var(--r-in)' }} /><Skeleton h={320} style={{ borderRadius: 'var(--r-in)' }} /></div>}
    <Picker open={pick} onClose={() => setPick(false)} cur={id} />
  </>
}

function Picker({ open, onClose, cur }: { open: boolean; onClose(): void; cur?: string }) {
  const [order, setOrder] = useState(0)
  const q = useInfiniteQuery({ queryKey: ['creator', 'archives', order], enabled: open, staleTime: 60e3, initialPageParam: 1, queryFn: ({ pageParam }) => getArchives(pageParam, order), getNextPageParam: (l) => (l.pager.pn * l.pager.ps < l.pager.total && l.list?.length ? l.pager.pn + 1 : undefined) })
  return <Dialog open={open} onClose={onClose} title="选择稿件" width={640}>
    <Segmented<number> value={order} onChange={setOrder} options={[{ value: 0, label: '最近发布' }, { value: 1, label: '播放最多' }, { value: 2, label: '点赞最多' }]} />
    <div className={s.picker}>{q.data?.pages.flatMap((p) => p.list ?? []).map((a) => <button type="button" key={a.bvid} aria-current={a.bvid === cur || undefined} onClick={() => { nav.replace('creator', { tab: 'data', bvid: a.bvid }); onClose() }}>
      <Img src={a.cover} w={112} h={63} className={s.pcover} /><span><b className={cx('clamp1', hang(a.title))}>{a.title}</b><small className="num">{num(arcStat(a, 'play'))} 播放　{num(arcStat(a, 'likes'))} 点赞　{ago(a.pubtime)}</small></span></button>)}
      <LoadMore more={!!q.hasNextPage} busy={q.isFetching} error={q.error} onLoad={() => void q.fetchNextPage()} endText="" /></div>
  </Dialog>
}

type Span = 'day' | 'first48' | 'recent'
const SPAN: Record<Span, string> = { day: '发布后 30 天', first48: '发布后 48 小时', recent: '最近 30 天' }
function One({ v }: { v: ArcView }) {
  const ov = useArcOverview(v.bvid), an = usePlayAnalyze(v.bvid), trend = useArcTrend(v.bvid), live = useRealtime(v)
  const [m, setM] = useState<ArcMetric>('play'), [span, setSpan] = useState<Span>('day')
  const [cid, setCid] = useState(v.videos?.[0]?.cid), quit = useQuit(cid)
  const g = an.data?.guest_interact, qi = quit.data?.quit_info, st = ov.data?.stat, med = (x?: number) => (x ? `同类中位数 ${rate(x)}` : '')
  const pts = (k: ArcMetric) => ((span === 'day' ? trend.data?.data_tendency : span === 'recent' ? trend.data?.last_30_day_data_tendency : trend.data?.hour_data_tendency)?.[k] ?? []).filter((p) => p.total_inc !== undefined)
  const label = span === 'first48' ? hour : day
  const csv = () => {
    const t = pts('play'), at = ARC_METRICS.map((k) => new Map(pts(k).map((p) => [p.date_key, p.total_inc])))
    saveCsv(`${v.title.slice(0, 40)} ${span === 'day' ? '发布后30天' : span === 'recent' ? '最近30天' : '发布后48小时'}`, [[span === 'first48' ? '时间' : '日期', ...ARC_METRICS.map(nameOf)], ...t.map((p) => [label(p.date_key), ...at.map((x) => x.get(p.date_key))])])
  }
  const play = Math.max(live ?? 0, v.view, st?.play ?? 0)
  return <div className={s.one}>
    <section className={s.ahead}>
      <button type="button" className={s.acover} aria-label={'播放 ' + v.title} onClick={() => nav.go('video', { bvid: v.bvid })}><Img src={v.cover} w={208} h={117} /></button>
      <div><h2 className={cx('clamp2 selectable', hang(v.title))}>{v.title}</h2><p className="num">{dateTime(v.pubtime)} 发布　{duration(v.duration)}{v.is_only_self && '　仅自己可见'}</p>
        {v.limit_state && <p className={s.limit}>稿件受限：{v.limit_reason || '未说明原因'}</p>}
        <div className={s.abtns}><Button small icon={<Play size={16} />} onClick={() => nav.go('video', { bvid: v.bvid })}>播放</Button><Button small icon={<MessageSquare size={16} />} onClick={() => nav.replace('creator', { tab: 'comments', bvid: v.bvid })}>管理评论</Button><Button small icon={<Download size={16} />} disabled={!trend.data} onClick={csv}>导出 CSV</Button></div></div>
      <div className={s.live}><span>实时播放</span><b>{play.toLocaleString()}</b></div>
    </section>

    <div className={s.two}>
      <Panel title="走势" sub={trend.data && logDate(trend.data.log_date) && `截至 ${logDate(trend.data.log_date)}`} side={<><Select<Span> value={span} onChange={setSpan} label="时间" options={[{ value: 'day', label: '发布后 30 天' }, { value: 'first48', label: '发布后 48 小时' }, { value: 'recent', label: '最近 30 天' }]} /></>}>
        <div className={s.chips}>{ARC_METRICS.map((k) => <button type="button" key={k} aria-pressed={m === k} onClick={() => setM(k)}>{nameOf(k)}<b className="num">{st ? num(k === 'play' ? play : st[k]) : '还没出'}</b></button>)}</div>
        <Load q={trend} h={280}>{() => { const p = pts(m); return <><Read>{conclude({ span: SPAN[span], name: nameOf(m), pts: p, at: label })}</Read><LineChart area height={250} labels={p.map((x) => label(x.date_key))} series={[{ name: nameOf(m), values: p.map((x) => x.total_inc ?? null) }]} /></> }}</Load>
      </Panel>
      <Panel title="观众看到哪里" sub={qi?.avg_play_progress ? `平均看到 ${duration(qi.avg_play_progress)}` : undefined} side={(v.videos?.length ?? 0) > 1 && <Select<number> label="分P" value={cid!} onChange={setCid} options={v.videos!.map((p) => ({ value: p.cid, label: `P${p.index} ${p.title}`.slice(0, 24) }))} />}>
        <Retention v={v} cid={cid} />
      </Panel>
    </div>

    <Panel title="观众反应">
      {an.error && !an.data ? <ErrorState small error={an.error} onRetry={() => an.refetch()} /> : <div className={s.rowx}>
        <Tile name="封标点击率" value={above(g?.tm_pass_rate) || null}>{g?.tm_pass_rate ? '和同类稿件比' : '看的人够多后才有'}</Tile>
        <Tile name="3 秒跳出率（越低越好）" value={g?.crash_rate ? rate(g.crash_rate) : null}>{med(g?.crash_rate_med)}</Tile>
        <Tile name="完播率" value={qi ? rate(qi.full_play_ratio) : null}>{med(qi?.full_play_ratio_medium)}</Tile>
        <Tile name="互动率" value={g?.interact_rate ? rate(g.interact_rate) : null}>{beats(g?.interact_pass_rate) || med(g?.interact_rate_med)}</Tile>
        <Tile name="播放转粉率" value={g ? rate(g.play_trans_fan_rate) : null}>{beats(g?.play_trans_fan_pass_rate)}{st && `${g?.play_trans_fan_pass_rate ? '，' : ''}涨粉 ${st.fan}`}</Tile>
      </div>}
    </Panel>

    <SelfCompare bvid={v.bvid} />

    <Load q={ov} h={260}>{(d) => <div className={s.cols}>
      <div className={s.stack}><Panel title="播放来源">{<ShareBar parts={d.play_proportion ? fromParts(d.play_proportion) : []} />}</Panel>
      <Panel title="谁在看"><ShareBar parts={d.audience_proportion ? [{ label: '非粉丝', value: d.audience_proportion.guest }, { label: '粉丝', value: d.audience_proportion.fans }] : []} />{(st?.unfollow ?? 0) > 0 && <p className={s.foot}>这个稿件带来 {st!.fan} 个新粉丝，取关 {st!.unfollow} 个</p>}</Panel></div>
      <People gender={d.gender} age={d.viewer_age} area={d.viewer_area} tags={d.viewer_ty} tagTitle="观众还喜欢" stack />
    </div>}</Load>
  </div>
}

function Retention({ v, cid }: { v: ArcView; cid?: number }) {
  const q = useQuit(cid), shots = useShots(v.bvid, cid).data
  // 先把缩略图下到缓存，悬停时不用等
  useEffect(() => { shots?.image?.forEach((u) => { new Image().src = https(u) }) }, [shots])
  if (!cid) return <Empty small title="这个稿件没有分段数据" />
  return <Load q={q} h={324}>{(d) => {
    const own = d.viewer_quit?.length ? [{ duration_key: 0, num: 10000 }, ...d.viewer_quit.filter((x) => x.duration_key > 0)] : []
    const peer = alignPeer(own, d.peer_viewer_quit ?? [], d.duration_info?.quit_duration ?? 0, d.duration_info?.peer_quit_duration ?? 0)
    const at = (f: number) => own.find((x) => x.num <= f)?.duration_key
    const half = at(5000)
    return <>
      <Read>{half !== undefined ? `到 ${duration(half)} 时，一半观众已经离开` : own.length ? '过半观众看到了最后' : '留存数据还没出'}</Read>
      <LineChart area max={10000} /* 有图例时矮一点，和左边的图底线对齐 */ height={peer.some((x) => x !== null) ? 268 : 294} labels={own.map((x) => duration(x.duration_key))} format={(n) => (n / 100).toFixed(n % 100 ? 1 : 0) + '%'} series={[{ name: '还在看', values: own.map((x) => x.num) }, ...(peer.some((x) => x !== null) ? [{ name: '同类稿件', values: peer, dashed: true }] : [])]} note={(i) => shots && <Shot s={shots} sec={own[i].duration_key} />} />
    </>
  }}</Load>
}
const https = (u: string) => u.replace(/^(https?:)?\/\//, 'https://')
/** 雪碧图里那一秒的画面。index 第一项是占位 */
function Shot({ s: d, sec }: { s: Shots; sec: number }) {
  const ix = (d.index ?? []).slice(1), per = d.img_x_len * d.img_y_len
  let i = 0; while (i + 1 < ix.length && ix[i + 1] <= sec) i++
  const src = d.image?.[Math.floor(i / per)]
  if (!src || !ix.length) return null
  const k = i % per, W = 176, H = Math.round((W * d.img_y_size) / d.img_x_size)
  return <div className={s.shot} style={{ width: W, height: H, backgroundImage: `url(${https(src)})`, backgroundSize: `${W * d.img_x_len}px auto`, backgroundPosition: `-${(k % d.img_x_len) * W}px -${Math.floor(k / d.img_x_len) * H}px` }} />
}

/** 和自己最近的稿件比 */
const SELF: { name: string; get(x: NonNullable<ArcCompare['list']>[number]): number | undefined; pct?: boolean; down?: boolean }[] = [
  { name: '前 48 小时播放', get: (x) => x.hour_stat?.play },
  { name: '播放', get: (x) => x.stat.play }, { name: '点赞', get: (x) => x.stat.like }, { name: '评论', get: (x) => x.stat.comment }, { name: '收藏', get: (x) => x.stat.fav }, { name: '投币', get: (x) => x.stat.coin }, { name: '涨粉', get: (x) => x.stat.total_new_attention_cnt },
  { name: '封标点击超过同类', get: (x) => x.stat.tm_pass_rate || undefined, pct: true }, { name: '3 秒跳出率', get: (x) => x.stat.crash_rate || undefined, pct: true, down: true }, { name: '完播率', get: (x) => x.stat.full_play_ratio || undefined, pct: true }, { name: '互动率', get: (x) => x.stat.interact_rate || undefined, pct: true },
]
function SelfCompare({ bvid }: { bvid: string }) {
  const q = useArcCompare(bvid), list = q.data?.list ?? [], me = list.find((x) => x.bvid === bvid), rest = list.filter((x) => x.bvid !== bvid)
  if (q.data && (!me || !rest.length)) return null
  return <Panel title="和自己比" sub={rest.length ? `对比最近其他 ${rest.length} 个稿件的平均值` : undefined}>
    <Load q={q} h={96}>{() => <div className={s.rowx}>{SELF.map((x) => { const now = x.get(me!), v = rest.map(x.get).filter((n): n is number => n !== undefined); if (now === undefined || !v.length) return null; const avg = Math.round(v.reduce((a, b) => a + b, 0) / v.length), f = x.pct ? rate : num; return <div key={x.name} className={s.tile}><span className={s.tname}>{x.name}</span><b className={cx(s.tval, 'num')}>{f(now)}</b><span className={s.tsub}><Delta now={now} last={avg} down={x.down} /><span>平均 {f(avg)}</span></span></div> })}</div>}</Load>
  </Panel>
}
