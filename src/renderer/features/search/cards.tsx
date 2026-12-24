import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, Plus, ThumbsUp, Eye, MessageSquare } from 'lucide-react'
import { A, api } from '@/lib/api'
import { ago, count, duration } from '@/lib/format'
import { queryClient } from '@/lib/query'
import { nav } from '@/lib/nav'
import { Avatar, Button, cx, Img, openMenu, PlayBoxIcon, Skeleton, toast, toastError } from '@/ui'
import { seconds, text } from './convert'
import s from './search.module.css'

/** 这批 mid 里我关注了谁 */
export function useRelations(mids: number[]) {
  const key = ['search', 'relations', mids.join(',')]
  const q = useQuery({
    queryKey: key, enabled: mids.length > 0, staleTime: 60e3, retry: false,
    queryFn: () => api.get<Record<string, { attribute: number }>>(A + '/x/relation/relations', { fids: mids.join(',') }),
  })
  const set = (mid: number, attribute: number) => queryClient.setQueryData(key, (d: any) => ({ ...d, [mid]: { attribute } }))
  return { attr: (mid: number) => q.data?.[mid]?.attribute ?? 0, set }
}
export type Relations = ReturnType<typeof useRelations>

function Follow({ user, rel }: { user: any; rel: Relations }) {
  const [busy, setBusy] = useState(false)
  const attr = rel.attr(user.mid), on = attr === 1 || attr === 2 || attr === 6
  const send = async (follow: boolean) => {
    setBusy(true); rel.set(user.mid, follow ? 2 : 0)
    try {
      await api.post(A + '/x/relation/modify', { fid: user.mid, act: follow ? 1 : 2, re_src: 11 }, { referer: 'https://space.bilibili.com/' })
      if (!follow) toast('已取消关注 ' + user.uname, { action: { label: '撤销', onClick: () => void send(true) } })
    } catch (e) { rel.set(user.mid, attr); toastError(e) } finally { setBusy(false) }
  }
  return <Button small disabled={busy} icon={on ? undefined : <Plus size={14} />}
    onClick={(e) => on ? openMenu(e.currentTarget, [{ label: '取消关注', danger: true, onClick: () => void send(false) }]) : void send(true)}>
    {on ? <>{attr === 6 ? '已互粉' : '已关注'}<ChevronDown size={14} /></> : '关注'}
  </Button>
}

export function UserCard({ u, rel }: { u: any; rel: Relations }) {
  const open = () => nav.go('space', { mid: u.mid })
  const verified = u.official_verify?.type === 0 || u.official_verify?.type === 1
  const recent = (u.res ?? []).filter((v: any) => v.bvid && !v.is_charge_video && !v.is_pay).slice(0, 3)
  return <article className={s.user}>
    <div className={s.who}>
      <button type="button" className={s.face} aria-label={u.uname + ' 的空间'} onClick={open}><Avatar src={u.upic} size={60} /></button>
      <div className={s.info}>
        <div className={s.nameline}>
          <button type="button" className={s.name} onClick={open}><h3 className="clamp1">{u.uname}</h3></button>
          {u.is_live === 1 && u.room_id > 0 && <button type="button" className={s.live} onClick={() => nav.go('room', { id: u.room_id })}>直播中</button>}
        </div>
        <p className={s.stats}><span className="num">{count(u.fans)}</span> 粉丝 · <span className="num">{count(u.videos)}</span> 个视频</p>
        <p className="clamp1" data-hl title={verified ? u.official_verify.desc : u.usign}>{(verified && u.official_verify.desc) || u.usign || '这个人还没写简介'}</p>
      </div>
      <Follow user={u} rel={rel} />
    </div>
    {recent.length > 0 && <div className={s.recent}>{recent.map((v: any) =>
      <button type="button" key={v.bvid} data-plate="row" title={text(v.title)} onClick={() => nav.go('video', { bvid: v.bvid })}><span className={s.lift} data-lift>
        <span className={s.thumbwrap}><Img src={v.pic} w={200} h={113} className={s.thumb} eager /><em className="num">{duration(seconds(v.duration))}</em></span>
        <span className="clamp2" data-hl>{text(v.title)}</span>
        <small aria-label={count(v.play) + ' 播放'}><PlayBoxIcon /><span className="num">{count(v.play)}</span>· {ago(v.pubdate)}</small>
      </span></button>)}</div>}
  </article>
}

export function PgcCard({ p }: { p: any }) {
  const go = (epId?: number) => nav.go('season', epId ? { epId } : { seasonId: p.season_id })
  const eps: any[] = p.eps ?? []
  // 网页接口的选集很多时只给头几集和尾几集，这里最多放 8 个
  const shown = eps.length > 8 ? eps.slice(0, 7) : eps
  const year = p.pubtime ? new Date(p.pubtime * 1000).getFullYear() : ''
  const facts = [p.season_type_name, year, p.areas, p.styles].filter(Boolean).join(' · ')
  return <article className={s.pgc}>
    <button type="button" className={s.postwrap} aria-label={'打开 ' + text(p.title)} onClick={() => go()}>
      <Img src={p.cover} w={126} h={168} className={s.poster} eager />
      {p.badges?.[0]?.text && <em>{p.badges[0].text}</em>}
    </button>
    <div className={s.pgcbody}>
      <div className={s.pgchead}>
        <button type="button" onClick={() => go()}><h3 className="clamp1">{text(p.title)}</h3></button>
        {p.media_score?.score > 0 && <span className={s.score}><b className="num">{p.media_score.score.toFixed(1)}</b> 分</span>}
      </div>
      <p className="clamp1">{facts}{p.index_show ? ' · ' + p.index_show : ''}</p>
      <p className="clamp2" data-hl>{text(p.desc)}</p>
      <div className={s.eps}>
        {shown.length > 1 ? <>
          {shown.map((e) => <button type="button" key={e.id} title={e.long_title || e.title} onClick={() => go(e.id)} className={cx(s.ep, "num clamp1")}>{e.index_title || e.title}</button>)}
          {(p.ep_size > shown.length) && <button type="button" className={s.allep} onClick={() => go()}>全部 {p.ep_size} 集</button>}
        </> : <Button small onClick={() => go()}>{p.button_text || '立即观看'}</Button>}
      </div>
    </div>
  </article>
}

export function ArticleCard({ a }: { a: any }) {
  const open = () => nav.go('article', { cvid: a.id })
  return <article className={s.article} data-plate="row" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open() }}><div className={s.alift} data-lift>
    <div className={s.atext}>
      <h3 className="clamp2">{text(a.title)}</h3>
      <p className="clamp2" data-hl>{text(a.desc)}</p>
      <div className={s.ameta}>
        {a.author && <button type="button" className="clamp1" onClick={(e) => { e.stopPropagation(); nav.go('space', { mid: a.mid }) }}>{a.author}</button>}
        <span>{ago(a.pub_time || a.pubdate)}</span>
        <span className="num"><Eye size={13} />{count(a.view)}</span>
        <span className="num"><ThumbsUp size={13} />{count(a.like)}</span>
        <span className="num"><MessageSquare size={13} />{count(a.reply)}</span>
      </div>
    </div>
    {a.image_urls?.[0] && <Img src={a.image_urls[0]} w={168} h={105} className={s.aimg} />}
  </div></article>
}

export const UserSkeleton = () => <div className={s.user}><div className={s.who}><Skeleton w={60} h={60} style={{ borderRadius: '50%' }} /><div className={s.info}><Skeleton w={140} /><Skeleton w={200} style={{ marginTop: 8 }} /></div></div><div className={s.recent}>{[0, 1, 2].map((i) => <Skeleton key={i} h="auto" style={{ borderRadius: 'var(--r-md)', aspectRatio: '16/9' }} />)}</div></div>
export const ArticleSkeleton = () => <div className={s.article}><div className={s.alift}><div className={s.atext}><Skeleton w="80%" h={18} /><Skeleton style={{ marginTop: 12 }} /><Skeleton w="40%" style={{ marginTop: 12 }} /></div><Skeleton w={168} h={95} style={{ borderRadius: 'var(--r-md)' }} /></div></div>
