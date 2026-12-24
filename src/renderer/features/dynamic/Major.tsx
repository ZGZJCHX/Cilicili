import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Clock, Gift, Lock, Radio, Trash2 } from 'lucide-react'
import { A, api } from '@/lib/api'
import { ago, count, dateTime } from '@/lib/format'
import { nav } from '@/lib/nav'
import { openLink } from '@/lib/link'
import { getMe } from '@/lib/me'
import { Button, DmBoxIcon, Img, PlayBoxIcon, addLater, cx, toast, toastError } from '@/ui'
import { https, liveInfo } from './model'
import s from './dynamic.module.css'

/** 左封面右标题，直接放在卡片上不再套底；视频、番剧、直播、关联内容都用它 */
function Row({ cover, title, desc, meta, badge, corner, small, full, onOpen, action }: { /** 详情里简介不截断 */ full?: boolean; cover?: string; title: string; desc?: string; meta?: React.ReactNode; badge?: string; corner?: string; small?: boolean; onOpen(): void; action?: React.ReactNode }) {
  const row = <div className={cx(s.row, small && s.rowSmall)} data-plate="row" role="link" tabIndex={0} onClick={(e) => { e.stopPropagation(); onOpen() }} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) { e.stopPropagation(); onOpen() } }}><div className={s.rowLift} data-lift>
    {cover && <div className={s.rowCover}><Img src={cover} w={small ? 112 : 240} h={small ? 63 : 135} className={s.rowImg} />{badge && <span className={s.picTag} data-top>{badge}</span>}{corner && <span className={cx(s.rowLen, 'num')}>{corner}</span>}{action}</div>}
    <div className={s.rowBody}><h4 className={full ? undefined : 'clamp2'} title={full ? undefined : title}>{title}</h4>{desc && !full && <p className="clamp2">{desc}</p>}{meta && <div className={cx(s.rowMeta, 'num')}>{meta}</div>}</div>
  </div></div>
  // 详情里简介写全，放到封面下面，不挤在旁边
  return full && desc ? <>{row}<p className={cx(s.rowDesc, 'selectable')}>{desc}</p></> : row
}
const Box = ({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) => <div className={s.box}>{icon}<span>{children}</span></div>

const Stats = ({ stat }: { stat: any }) => <><span><PlayBoxIcon />{count(stat.play)}</span><span><DmBoxIcon />{count(stat.danmaku)}</span></>
/** opus 以外的 major */
export function Major({ major, full }: { major: any; full?: boolean }) {
  if (!major) return null
  const a = major.archive
  if (a) {
    const only = a.badge?.text === '充电专属'
    return <Row full={full} cover={https(a.cover)} title={a.title} desc={only ? undefined : a.desc} badge={a.badge?.text && !/^(投稿|动态)视频$/.test(a.badge.text) ? a.badge.text : undefined} corner={a.duration_text}
      meta={a.stat && <Stats stat={a.stat} />}
      onOpen={() => (a.bvid ? nav.go('video', { bvid: a.bvid }) : void openLink(https(a.jump_url)))}
      action={a.bvid && <button type="button" className={s.later} aria-label="稍后再看" title="稍后再看" onClick={(e) => { e.stopPropagation(); void addLater({ bvid: a.bvid, aid: Number(a.aid) || undefined }) }}><Clock size={16} /></button>} />
  }
  const p = major.pgc
  if (p) return <Row cover={https(p.cover)} title={p.title} badge={p.badge?.text || '番剧'} meta={p.stat && <Stats stat={p.stat} />} onOpen={() => (Number(p.epid) ? nav.go('season', { epId: Number(p.epid) }) : nav.go('season', { seasonId: Number(p.season_id) }))} />
  if (major.live_rcmd) {
    const l = liveInfo(major)
    if (l) return <Row cover={l.cover} title={l.title} badge={l.live ? '直播中' : '直播'} meta={<><Radio size={12} /><span>{[l.area, l.watched].filter(Boolean).join(' · ')}</span></>} onOpen={() => nav.go('room', { id: l.room_id })} />
  }
  if (major.live) { const l = major.live; return <Row cover={https(l.cover)} title={l.title} badge={l.badge?.text || '直播'} desc={l.desc_first} onOpen={() => nav.go('room', { id: Number(l.id) })} /> }
  if (major.type === 'MAJOR_TYPE_NONE') return <Box icon={<Trash2 size={16} />}>{major.none?.tips || '原动态已删除'}</Box>
  if (major.blocked) return <Box icon={<Lock size={16} />}>{major.blocked.hint_message?.replace(/\n/g, ' ') || '充电专属内容'}</Box>
  const o = major.ugc_season ?? major.common ?? major.music ?? major.courses ?? major.medialist ?? major.upower_common
  if (o?.title) return <Row small cover={https(o.cover)} title={o.title} desc={o.desc ?? o.sub_title ?? o.label} onOpen={() => void openLink(https(o.jump_url))} />
  return null
}

function Reserve({ r, dynId }: { r: any; dynId: string }) {
  const [state, set] = useState<{ status: number; total: number; desc2?: string }>({ status: r.button?.status ?? 1, total: r.reserve_total })
  const [busy, setBusy] = useState(false)
  const booked = state.status === 2
  // type 2 是预约按钮，其他是"去观看"一类的跳转按钮
  const canBook = !r.button || r.button.type === 2
  const click = async () => {
    setBusy(true)
    const prev = state
    set({ status: booked ? 1 : 2, total: state.total + (booked ? -1 : 1), desc2: undefined })
    try {
      const d = await api.post(A + '/x/dynamic/feed/reserve/click', undefined, { json: { reserve_id: r.rid, cur_btn_status: prev.status, dynamic_id_str: dynId, reserve_total: prev.total, spmid: '' }, csrf: 'query', referer: 'https://t.bilibili.com/' })
      set({ status: d?.final_btn_status ?? (booked ? 1 : 2), total: d?.reserve_update ?? prev.total + (booked ? -1 : 1), desc2: d?.desc_update })
      toast(booked ? '已取消预约' : '已预约')
    } catch (e) { set(prev); toastError(e) } finally { setBusy(false) }
  }
  const people = state.desc2 ?? (state.total !== r.reserve_total ? `${count(state.total)}人预约` : r.desc2?.text)
  return <div className={s.addon} onClick={(e) => e.stopPropagation()}>
    <div className={s.addonBody}>
      <h4 className="clamp1">{r.title}</h4>
      <p className="num">{[r.desc1?.text, people].filter(Boolean).join(' · ')}</p>
      {r.desc3?.text && <a className={cx(s.mark, 'clamp1')} onClick={() => void openLink(https(r.desc3.jump_url))}><Gift size={14} />{r.desc3.text}</a>}
    </div>
    {canBook ? <Button small busy={busy} icon={booked ? <Check size={14} /> : undefined} onClick={click}>{booked ? '已预约' : '预约'}</Button>
      : r.button.jump_url && <Button small onClick={() => void openLink(https(r.button.jump_url))}>{r.button.jump_style?.text || '查看'}</Button>}
  </div>
}

function Vote({ v, url }: { v: any; url: string }) {
  const q = useQuery({ queryKey: ['vote', String(v.vote_id)], queryFn: () => api.get(A + '/x/vote/vote_info', { vote_id: v.vote_id }) })
  const [picked, setPicked] = useState<number[]>([])
  const [mine, setMine] = useState<number[] | null>(null)
  const [busy, setBusy] = useState(false)
  const info = q.data?.vote_info ?? q.data?.info
  const options: any[] = info?.options ?? []
  const my: number[] = mine ?? info?.my_votes ?? q.data?.my_votes ?? []
  const ended = info?.end_time ? info.end_time * 1000 < Date.now() : false
  const result = ended || my.length > 0
  const max = info?.choice_cnt || 1
  const total = options.reduce((n, o) => n + (o.cnt ?? 0), 0) || 1
  const idx = (o: any) => o.opt_idx ?? o.idx
  const pick = (i: number) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : max === 1 ? [i] : p.length < max ? [...p, i] : p))
  const submit = async () => {
    setBusy(true)
    try {
      const me = await getMe()
      await api.post(A + '/x/vote/do_vote', undefined, { json: { vote_id: Number(v.vote_id), votes: picked, voter_uid: me.mid, status: 0 }, csrf: 'query', referer: 'https://t.bilibili.com/' })
      setMine(picked); toast('已投票'); void q.refetch()
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  return <div className={s.vote} onClick={(e) => e.stopPropagation()}>
    <h4>{info?.title || v.title || v.desc || '投票'}</h4>
    <p className="num">{count(info?.join_num ?? v.join_num)}人参与{info?.end_time ? (ended ? ' · 已结束' : ` · ${dateTime(info.end_time).slice(5)} 截止`) : ''}{!result && max > 1 ? ` · 最多选 ${max} 项` : ''}</p>
    {q.isError && <p>投票内容没能加载 <a onClick={() => void q.refetch()}>重试</a></p>}
    {options.map((o) => { const i = idx(o), pct = Math.round(((o.cnt ?? 0) / total) * 100), on = result ? my.includes(i) : picked.includes(i)
      return <button type="button" key={i} className={s.option} data-on={on || undefined} disabled={result} aria-pressed={on} onClick={() => pick(i)}>
        {result && <i style={{ width: pct + '%' }} />}<span className="clamp1">{o.opt_desc ?? o.desc}</span>{on && <Check size={16} />}{result && <em className="num">{pct}%</em>}
      </button> })}
    {!result && !!options.length && <div className={s.voteFoot}><Button small busy={busy} disabled={!picked.length} onClick={submit}>投票</Button><a onClick={() => void openLink(url)}>在网页查看</a></div>}
  </div>
}

/** 正文下面的附加模块。带货、充电抽奖、游戏推广一律不渲染 */
export function Additional({ add, dynId }: { add: any; dynId: string }) {
  if (!add) return null
  if (add.type === 'ADDITIONAL_TYPE_RESERVE' && add.reserve) return <Reserve r={add.reserve} dynId={dynId} />
  if (add.type === 'ADDITIONAL_TYPE_VOTE' && add.vote) return <Vote v={add.vote} url={`https://t.bilibili.com/${dynId}`} />
  if (add.type === 'ADDITIONAL_TYPE_UGC' && add.ugc) return <Row small cover={https(add.ugc.cover)} title={add.ugc.title} corner={add.ugc.duration} meta={add.ugc.desc_second} onOpen={() => void openLink(https(add.ugc.jump_url))} />
  return null
}
export const lockTag = <span className={s.lock}><Lock size={12} />充电专属</span>
export const when = (ts: unknown) => ago(Number(ts))
