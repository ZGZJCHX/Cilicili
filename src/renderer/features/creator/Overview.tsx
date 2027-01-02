import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, CircleAlert, Hourglass, ThumbsUp, MessageSquare } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { A, api } from '@/lib/api'
import { ago, img } from '@/lib/format'
import { useMe } from '@/lib/me'
import { nav } from '@/lib/nav'
import { Avatar, Button, Empty, ErrorState, Fold, Img, Page, PlayBoxIcon, Segmented, Skeleton, hang, toast, toastError } from '@/ui'
import { LineChart } from '@/features/charts'
import { Editor, type EditorProps } from '@/features/comments/Editor'
import { above, beats, conclude, day, logDate, nameOf, num, pending, rate, trimHead, useAudits, useCompare, useEmotes, useGraph, useHome, useNum, usePlayAnalyze, useReplies, type Metric, type UpReply } from './data'
import { Load, Metrics, Panel, Read } from './parts'
import s from './creator.module.css'

const MAIN: Metric[] = ['play', 'fan', 'comment'], REST: Metric[] = ['like', 'fav', 'coin', 'dm', 'share']
/** 首页接口里的累计值用的是另一套键名 */
const TOTAL: Partial<Record<Metric, string>> = { play: 'play', fan: 'fans', comment: 'reply', like: 'like', fav: 'fav', coin: 'coin', dm: 'dm', share: 'share' }
const RANGE: Record<number, number> = { 7: 0, 30: 1, 90: 2 }

export default function Overview() {
  const qc = useQueryClient()
  return <Page onRefresh={() => void qc.invalidateQueries({ queryKey: ['creator'] })}><div className={s.box}><div className={s.over}>
    {/* 四块放同一张网格：下面一行的两个标题齐平 */}<div className={s.main}><Notices /><Trend /></div><div className={s.main}><Latest /></div>
    <div className={s.main}><Comments /></div><div className={s.main}><Peers /></div>
  </div></div></Page>
}

/** 需要处理的稿件；都正常就不占地方 */
function Notices() {
  const { data } = useAudits()
  if (!data || (!data.bad.length && !data.busy.length)) return null
  return <div className={s.notices}>
    {data.bad.map((a) => <div key={a.aid} className={s.notice} data-bad><CircleAlert size={20} /><div><b className="clamp1">{a.title}</b><p className="clamp2">{a.state_desc || '未通过审核'}{(a.reject_reason || a.modify_advise) && `：${a.reject_reason || a.modify_advise}`}</p></div><Button small onClick={() => nav.go('creator', { tab: 'upload', bvid: a.bvid })}>修改稿件</Button></div>)}
    {data.busy.map((a) => <div key={a.aid} className={s.notice}><Hourglass size={20} /><div><b className="clamp1">{a.title}</b><p>{a.state_desc || '审核中'}</p></div></div>)}
    {data.n.not_pubed > data.bad.length && <button type="button" className={s.more} onClick={() => nav.go('creator', { tab: 'content' })}>查看全部 {data.n.not_pubed} 个未通过稿件<ChevronRight size={16} /></button>}
  </div>
}

function Trend() {
  const [m, setM] = useState<Metric>('play'), [days, setDays] = useState(30)
  const home = useHome(), graph = useGraph(), stat = useNum(RANGE[days])
  const date = logDate(stat.data?.log_date), before = `前 ${days} 天`
  const total = (k: Metric) => { const d = home.data?.video?.metrics?.find((x) => x.key === TOTAL[k]); return d && `累计 ${d.total.toLocaleString('zh-CN')}，昨日 ${d.incr > 0 ? '+' : d.incr < 0 ? '−' : ''}${Math.abs(d.incr).toLocaleString('zh-CN')}` }
  return <Panel className={s.trend} title="走势" sub={date && `截至 ${date}，每天 12 点更新`} side={<Segmented<number> value={days} onChange={setDays} options={[7, 30, 90].map((d) => ({ value: d, label: `近 ${d} 天` }))} />}>
    <Metrics q={stat} main={MAIN} rest={REST} names={nameOf} before={before} on={m} onPick={setM} tip={total} />
    <Load q={graph} h={286}>{(g) => {
      const { pts, from } = trimHead((g.data_tendency[m] ?? []).slice(-days))
      // 换时间段时上面的数还是旧的那段，先只用图里的数
      const d = stat.isPlaceholderData ? undefined : stat.data, fresh = !!d && [...MAIN, ...REST].every((k) => !d[`${k}_last`])
      return <>
        <Read note={[from && `${day(from)} 起有数据`, fresh && `${before}没有数据可比`].filter(Boolean).join('，')}>{conclude({ span: `近 ${days} 天`, name: nameOf(m), now: d?.[m], last: fresh ? undefined : d?.[`${m}_last`], before, pts })}</Read>
        <LineChart labels={pts.map((p) => day(p.date_key))} series={[{ name: '每日' + nameOf(m), values: pts.map((p) => p.total_inc ?? null) }]} area height={300} note={(i) => { const top = m === 'play' && g.tendency_rank?.find((r) => r.date_key === pts[i].date_key)?.arc_ranks?.filter((x) => x.daily > 0); return top && top.length > 1 ? top.slice(0, 3).map((x) => <p key={x.bvid}><b className="num">{num(x.daily)}</b><span className="clamp1">{x.title}</span></p>) : null }} />
      </>
    }}</Load>
  </Panel>
}

function Latest() {
  const home = useHome(), v = home.data?.recent_archive, an = usePlayAnalyze(v?.bvid)
  if (home.error && !home.data) return <Panel title="最新稿件"><ErrorState small error={home.error} onRetry={() => home.refetch()} /></Panel>
  if (!home.data) return <Panel title="最新稿件"><Skeleton h="auto" style={{ aspectRatio: '16/9', borderRadius: 'var(--r-in)' }} /><Skeleton h={20} w="80%" style={{ margin: '12px 0' }} /><Skeleton h={150} style={{ borderRadius: 'var(--r-in)' }} /></Panel>
  if (!v) return <Panel title="最新稿件"><Empty small title="还没有投过稿"><p>发布后，这里会显示最新稿件的表现。</p><Button kind="primary" onClick={() => nav.go('creator', { tab: 'upload' })}>去投稿</Button></Empty></Panel>
  const g = an.data?.guest_interact, video = () => nav.go('video', { bvid: v.bvid })
  // 首页接口有时直接给"超过89%同类稿件"，有时给数值
  const ctrText = v.ctr.replace(/^超过(\d+%)(.*)/, '高于 $1 $2')
  const med = (x?: number, who = '同类中位数') => (x ? `${who} ${rate(x)}` : '')
  return <Panel title="最新稿件" side={<Button small kind="ghost" className={s.flush} onClick={() => nav.go('creator', { tab: 'data', bvid: v.bvid })}>详细分析<ChevronRight size={16} /></Button>}>
    <div className={s.latest}>
      <button type="button" className={s.lcover} onClick={video} aria-label={'播放 ' + v.title}><Img src={v.cover} w={420} h={236} />{v.state !== 0 && <span>{v.state_desc}</span>}</button>
      <div className={s.linfo}>
        <h3 className={`clamp2 ${hang(v.title) ?? ''}`} title={v.title}>{v.title}</h3>
        <div className={s.lstats}><span title="播放"><PlayBoxIcon size={16} />{num(v.stat.play)}</span><span title="点赞"><ThumbsUp size={16} />{num(v.stat.like)}</span><span title="评论"><MessageSquare size={16} />{num(v.stat.reply)}</span></div>
        <dl className={s.rates}>
          <Rate name="封标点击率" value={above(g?.tm_pass_rate) || ctrText.replace(/同类稿件$/, '')} say="和同类稿件比" />
          <Rate name="3 秒跳出率" value={g?.crash_rate ? rate(g.crash_rate) : v.bounce_3s} say={med(g?.crash_rate_med)} hint="越低越好" />
          <Rate name="互动率" value={g?.interact_rate ? rate(g.interact_rate) : v.interact} say={beats(g?.interact_pass_rate) || med(g?.interact_rate_med)} />
        </dl>
      </div>
    </div>
  </Panel>
}
const Rate = ({ name, value, say, hint }: { name: string; value?: string; say?: string; hint?: string }) => <div><dt>{name}{hint && <small>{hint}</small>}</dt><dd className="num" data-none={!value || undefined}>{value || '还没出'}</dd><p>{value ? say : '看的人够多后才有'}</p></div>

const PEER: [string, string][] = [['play', '播放'], ['like', '点赞'], ['new_fans', '新增粉丝'], ['replydm', '评论和弹幕'], ['avs', '投稿数']]
/** 小账号看绝对值没感觉，和同类放在一起才知道好坏 */
function Peers() {
  const q = useCompare()
  return <Panel title="和同类 UP 主比">
    <Load q={q} h={190}>{(d) => <table className={s.peers}><thead><tr><th /><th>我</th><th>同类中位数</th><th>高于</th></tr></thead><tbody>{PEER.map(([k, n]) => <tr key={k}><th scope="row">{n}</th><td><b className="num">{num(d[k])}</b></td><td className="num">{num(d[k + '_mid'])}</td><td className="num">{d[k + '_pass_peer'] === undefined ? '还没出' : <span className={s.pass}><i style={{ width: d[k + '_pass_peer'] / 100 + '%' }} /><em>{Math.min(99, Math.round(d[k + '_pass_peer'] / 100))}%</em></span>}</td></tr>)}</tbody></table>}</Load>
  </Panel>
}

// ---------- 待回复 ----------
function Comments() {
  const me = useMe(), q = useReplies(), qc = useQueryClient()
  const [open, setOpen] = useState(0), [n, setN] = useState(6)
  const list = q.data && me ? pending(q.data, me.mid) : undefined
  const send = (r: UpReply): EditorProps['onSend'] => async (d) => {
    const nested = r.root > 0, at = { ...d.atMap }
    if (nested) at[r.member.uname] = r.mid
    await api.post(A + '/x/v2/reply/add', { type: r.type, oid: r.oid, root: r.root || r.rpid, parent: r.rpid, message: nested ? `回复 @${r.member.uname} :${d.text}` : d.text, plat: 1, gaia_source: 'main_web', at_name_to_mid: Object.keys(at).length ? JSON.stringify(at) : undefined, pictures: d.pictures.length ? JSON.stringify(d.pictures) : undefined }, { wbi: true })
    setOpen(0); toast('回复已发送')
    // 放一条自己的回复占位，这条评论立刻从待回复里消失
    qc.setQueryData<UpReply[]>(['creator', 'replies'], (l) => l && [{ ...r, rpid: -r.rpid, mid: me!.mid, parent: r.rpid }, ...l])
  }
  const like = async (r: UpReply) => {
    const set = (on: boolean) => qc.setQueryData<UpReply[]>(['creator', 'replies'], (l) => l?.map((x) => (x.rpid === r.rpid ? { ...x, action: on ? 1 : 0, like: Math.max(0, x.like + (on ? 1 : -1)) } : x)))
    const on = r.action !== 1; set(on)
    try { await api.post(A + '/x/v2/reply/action', { type: r.type, oid: r.oid, rpid: r.rpid, action: on ? 1 : 0 }) } catch (e) { set(!on); toastError(e) }
  }
  return <Panel title="待回复的评论" sub={list?.length ? `最近 ${q.data!.length} 条评论里有 ${list.length} 条没回` : undefined} side={<Button small kind="ghost" className={s.flush} onClick={() => nav.go('creator', { tab: 'comments' })}>全部评论<ChevronRight size={16} /></Button>}>
    {q.error && !q.data ? <ErrorState small error={q.error} onRetry={() => q.refetch()} /> : !list ? <div className={s.replies}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={84} style={{ borderRadius: 'var(--r-in)' }} />)}</div>
      : !list.length ? <Empty small title={q.data!.length ? '最近的评论都回过了' : '还没有收到评论'} />
      : <><div className={s.replies}>{list.slice(0, n).map((r) => <article key={r.rpid} className={s.reply} data-open={open === r.rpid || undefined}>
          <Avatar src={r.member.avatar} mid={r.mid} name={r.member.uname} size={36} />
          <div>
            <div className={s.rhead}><b className="clamp1">{r.member.uname}</b><time>{ago(r.ctime)}</time></div>
            {r.root > 0 && r.parent_info?.content?.message && <p className={`${s.quote} clamp1`}>{r.parent_info.mid === me?.mid ? '回复我：' : '回复：'}{noAt(r.parent_info.content.message)}</p>}
            <Fold open={open === r.rpid} lines={3} className={`${s.rtext} selectable`}><Text r={r} /></Fold>
            {!!r.content.pictures?.length && <div className={s.rpics}>{r.content.pictures.slice(0, 4).map((p) => <img key={p.img_src} src={img(p.img_src, 64, 64)} alt="评论图片" loading="lazy" />)}</div>}
            <div className={s.rfoot}>
              <button type="button" aria-expanded={open === r.rpid} onClick={() => setOpen(open === r.rpid ? 0 : r.rpid)}><MessageSquare size={16} />回复</button>
              <button type="button" aria-pressed={r.action === 1} onClick={() => void like(r)}><ThumbsUp size={16} fill={r.action === 1 ? 'currentColor' : 'none'} />{r.action === 1 ? '已赞' : '点赞'}{r.like > 0 && <span className="num">{num(r.like)}</span>}</button>
              <button type="button" className="clamp1" title={r.title} onClick={() => nav.go('video', { bvid: r.bvid, reply: { root: r.root || r.rpid, rpid: r.rpid } })}>{r.title}</button>
            </div>
            <Fold open={open === r.rpid}><div className={s.editor}><Editor autoFocus allowImages placeholder={`回复 ${r.member.uname}`} draftKey={'creator-reply-' + r.rpid} onSend={send(r)} onCancel={() => setOpen(0)} /></div></Fold>
          </div>
        </article>)}</div>
        {list.length > n && <button type="button" className={s.more} onClick={() => setN(n + 10)}>再看 {Math.min(10, list.length - n)} 条<ChevronDown size={14} /></button>}</>}
  </Panel>
}
const noAt = (t: string) => t.replace(/^回复 @[^:：]+ ?[:：]\s*/, '')
/** 正文里的表情换成图片，去掉已经在引用里表达的"回复 @某人 :" */
function Text({ r }: { r: UpReply }): ReactNode {
  const t = r.root > 0 ? noAt(r.content.message) : r.content.message
  const own = r.content.emote, all = useEmotes()
  return t.split(/(\[[^\]]+\])/).map((x, i) => { const u = x[0] === '[' && (own?.[x]?.url ?? all?.get(x)); return u ? <img key={i} className={s.emote} src={img(u, 22)} alt={x} /> : x })
}
