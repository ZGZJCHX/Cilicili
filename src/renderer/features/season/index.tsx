import { Activity, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown, PanelRightClose, PanelRightOpen, Plus, TriangleAlert } from 'lucide-react'
import { PlayerSlot } from '@/features/player/PlayerSlot'
import { Comments } from '@/features/comments/Comments'
import { A, api } from '@/lib/api'
import { count } from '@/lib/format'
import { nav, useWindowTitle } from '@/lib/nav'
import { queryClient } from '@/lib/query'
import { player, usePlayer, type PlayTarget } from '@/lib/player-bus'
import type { Routes } from '@/lib/types'
import { Button, ErrorState, Fold, IconButton, Img, Page, Skeleton, Tabs, cx, hang, openMenu, toast, toastError } from '@/ui'
import { castLines, epId, epName, neighbor, pickEpisode, progressLine, split, type Episode, type Season, type UserStatus } from './data'
import { Episodes } from './Episodes'
import s from './season.module.css'

export default function SeasonPage({ seasonId, epId: wantedEp, mediaId }: Routes['season']) {
  const md = useQuery({
    queryKey: ['pgc-media', mediaId], enabled: !!mediaId && !seasonId && !wantedEp,
    queryFn: () => api.get(A + '/pgc/review/user', { media_id: mediaId }).then((r) => r.media.season_id as number),
  })
  const sid = seasonId ?? md.data
  const q = useQuery({
    queryKey: sid ? ['season', sid] : ['season', 'ep', wantedEp], enabled: !!(sid || wantedEp), staleTime: 5 * 60e3,
    queryFn: async () => {
      const d = await api.get<Season>(A + '/pgc/view/web/season', sid ? { season_id: sid } : { ep_id: wantedEp })
      // 之后切集时路由里会带上 season_id，提前放好缓存避免整页重新加载
      queryClient.setQueryData(['season', d.season_id], d)
      return d
    },
  })
  const error = md.error ?? q.error
  if (error) return <Page><ErrorState error={error} onRetry={() => (md.error ? md.refetch() : q.refetch())} /></Page>
  if (!q.data) return <div className={s.wrap}>
    <div className={s.stage}><Skeleton h="100%" style={{ borderRadius: 'var(--r-in)' }} /></div>
    <div className={s.pad}><div className={s.headRow}><Skeleton w={72} h={96} style={{ flex: 'none', borderRadius: 'var(--r-md)' }} /><div style={{ flex: 1 }}><Skeleton h={20} w="70%" /><Skeleton w="45%" style={{ marginTop: 8 }} /><Skeleton w="60%" style={{ marginTop: 8 }} /></div></div>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={63} style={{ borderRadius: 'var(--r-in)' }} />)}</div>
  </div>
  return <SeasonView key={q.data.season_id} season={q.data} wanted={wantedEp} />
}

const STATUS = [{ v: 1, label: '想看' }, { v: 2, label: '在看' }, { v: 3, label: '看过' }]

function SeasonView({ season, wanted }: { season: Season; wanted?: number }) {
  // 因地区或会员看不了时播放器没有标题，标题行用番剧名
  useEffect(() => { useWindowTitle.setState({ title: season.title }); return () => useWindowTitle.setState({ title: undefined }) }, [season.title])
  const sid = season.season_id, qc = useQueryClient()
  const statusKey = ['season-status', sid]
  const stq = useQuery({ queryKey: statusKey, queryFn: () => api.get<UserStatus>(A + '/pgc/view/web/season/user/status', { season_id: sid }), initialData: season.user_status, initialDataUpdatedAt: 0, staleTime: 30e3 })
  const us = stq.data
  // 没指定看哪一集时，等最新的观看进度回来再挑，免得先放第一集又跳走
  const ready = !!wanted || stq.isFetchedAfterMount || stq.isError
  const { main, extra } = useMemo(() => split(season), [season])
  const ep = ready ? pickEpisode(season, wanted, us) : undefined
  const id = ep ? epId(ep) : 0
  // 宽屏 = 收起面板，和播放器上的宽屏按钮是同一个开关
  const wide = usePlayer((p) => p.layout !== 'normal')
  const setWide = (y: boolean) => usePlayer.setState({ layout: y ? 'wide' : 'normal' })
  const [tab, setTab] = useState<'intro' | 'comments'>('intro')

  const blocked = !!ep?.rights?.area_limit || !!us.area_limit
  const needPay = !!ep && (ep.status === 8 || ep.status === 13) && !us.pay && !(ep.status === 13 && us.vip_info?.status)

  const go = (e: Episode) => nav.replace('season', { seasonId: sid, epId: epId(e) })
  const target = (e: Episode): PlayTarget => ({
    // 花絮里有普通视频（status 0），按普通视频播
    kind: e.status === 0 ? 'video' : 'pgc', bvid: e.bvid, aid: e.aid, cid: e.cid, epId: epId(e), seasonId: sid,
    title: `${season.title} ${epName(e, season.type)} ${e.long_title}`.trim(), cover: e.cover || season.cover,
    duration: e.duration ? e.duration / 1000 : undefined, route: { name: 'season', params: { seasonId: sid, epId: epId(e) } },
    next: () => { const n = neighbor(season, epId(e), 1); return n ? target(n) : null },
    prev: () => { const n = neighbor(season, epId(e), -1); return n ? target(n) : null },
  })

  const played = useRef(0)
  useEffect(() => {
    if (!ep) return
    const t = usePlayer.getState().target
    // 页面在后台时自动连播到了别的集：跟过去，不要拽回旧的那集
    if (played.current === id && t?.seasonId === sid && t.epId && t.epId !== id) { nav.replace('season', { seasonId: sid, epId: t.epId }); return }
    played.current = id
    // 看不了就把上一部的画面和标题也清掉
    if (blocked) { player.close(); return }
    player.play(target(ep))
  }, [id, blocked])
  // 页面开着时自动连播 / 小窗上一集下一集：选集跟着走
  useEffect(() => usePlayer.subscribe((now, old) => {
    const t = now.target
    if (t && t !== old.target && t.seasonId === sid && t.epId && t.epId !== old.target?.epId && t.epId !== played.current) { played.current = t.epId; nav.replace('season', { seasonId: sid, epId: t.epId }) }
  }), [sid])

  const watched = useWatched(sid, main, us)
  const mainTitle = season.type === 2 ? '正片' : '选集'
  const upMid = season.up_info?.mid
  const cast = season.type === 1 || season.type === 4 ? '声优' : '演员'
  const changeStatus = async (next: Partial<UserStatus>) => {
    const prev = qc.getQueryData<UserStatus>(statusKey)
    qc.setQueryData(statusKey, { ...us, ...next })
    const noun = season.type === 1 || season.type === 4 ? '追番' : '追剧'
    try {
      if (next.follow === 0) { await api.post(A + '/pgc/web/follow/del', { season_id: sid }); toast(`已取消${noun}`) }
      else if (!us.follow) { await api.post(A + '/pgc/web/follow/add', { season_id: sid }); toast(`已${noun}`) }
      else { await api.post(A + '/pgc/web/follow/status/update', { season_id: sid, status: next.follow_status }); toast('已标记' + STATUS.find((x) => x.v === next.follow_status)?.label) }
      void queryClient.invalidateQueries({ queryKey: ['pgc-follow'] })
    } catch (e) { qc.setQueryData(statusKey, prev); toastError(e) }
  }
  return <div className={s.wrap} data-wide={wide || undefined}>
    <div className={s.stage}>
      {!ready ? <div className={s.blocked} /> : !ep ? <div className={s.blocked}><h3>{season.publish?.is_started === 0 ? '还没开播' : '还没有可看的内容'}</h3><p>{season.publish?.pub_time_show}</p></div>
        : blocked ? <div className={s.blocked}><h3>这一集在你所在的地区看不了</h3><p>版权方限制了播放地区。换一个网络出口，或选别的集、别的版本。</p></div>
        : <PlayerSlot />}
    </div>
    {wide && <div className={s.unfold}><IconButton label="展开面板" onClick={() => setWide(false)}><PanelRightOpen size={20} /></IconButton></div>}
    <aside className={s.side} aria-label="剧集信息">
      <header className={s.phead}><Tabs<'intro' | 'comments'> className={tab === 'comments' ? s.hot : undefined} value={tab} options={[{ value: 'intro', label: '简介' }, { value: 'comments', label: '评论' }]} onChange={setTab} /><IconButton label="收起面板" onClick={() => setWide(true)}><PanelRightClose size={20} /></IconButton></header>
      <div className={s.pbody}>
        <Activity mode={tab === 'intro' ? 'visible' : 'hidden'}><Page pad={false}><div className={s.pad}>
          <Head season={season} ep={ep} us={us} onStatus={changeStatus} />
          {needPay && !blocked && <p className={s.notice}><TriangleAlert size={16} />{ep!.status === 8 ? '付费内容，当前账号没有购买' : '大会员内容，当前账号不是大会员'}</p>}
          {ep && (main.length + extra.length > 0) && <Episodes main={main} extra={extra} type={season.type} cur={id} watched={watched} last={us.progress?.last_ep_id} mainTitle={mainTitle} status={progressLine(season, us)} onPick={go} />}
          {season.evaluate && <Desc key={sid} text={season.evaluate} />}
          <Others season={season} />
          <Cast title={cast} text={season.actors} />
          <Cast title="制作" text={season.staff} />
        </div></Page></Activity>
        <Activity mode={tab === 'comments' ? 'visible' : 'hidden'}><Page key={id} pad={false}><div className={s.pad}>{ep && ep.aid > 0 ? <Comments hideTitle key={ep.aid} oid={ep.aid} type={1} upMid={upMid} /> : <p className={s.meta}>这一集没有评论区</p>}</div></Page></Activity>
      </div>
    </aside>
  </div>
}

function Head({ season, ep, us, onStatus }: { season: Season; ep?: Episode; us: UserStatus; onStatus(n: Partial<UserStatus>): void }) {
  const noun = season.type === 1 || season.type === 4 ? '追番' : '追剧'
  const meta = [season.areas?.map((a) => a.name).join(' / '), season.styles?.slice(0, 5).join(' · '), season.new_ep?.desc?.includes('上映') ? season.new_ep.desc : season.publish?.pub_time_show?.slice(0, 11)].filter(Boolean)
  return <div>
    <div className={s.headRow}>
      <Img src={season.cover} w={72} h={96} className={s.poster} eager />
      <div className={s.headText}>
        <h1 className={cx('selectable clamp2', hang(season.title))} title={season.title}>{season.title}</h1>
        {ep && ep.title !== '正片' && <p className={s.epTitle}>{[epName(ep, season.type), ep.long_title].filter(Boolean).join('　')}</p>}
        <p className={s.rating}>{season.rating ? <><b>{season.rating.score.toFixed(1)}</b><span className="num">{count(season.rating.count)} 人评分</span></> : '暂无评分'}</p>
      </div>
    </div>
    <p className={s.meta}>
      {season.stat && <><span><b className="num">{count(season.stat.views)}</b> 播放</span><span><b className="num">{count(season.stat.danmakus)}</b> 弹幕</span><span><b className="num">{season.stat.follow_text?.match(/^[\d.]+[万亿]?/)?.[0] ?? count(season.stat.favorites)}</b> {noun}</span></>}
      {meta.map((m, i) => <span key={i}>{m}</span>)}
    </p>
    <div className={s.actions}>
      {!us.follow
        ? <Button kind="primary" icon={<Plus size={16} />} onClick={() => onStatus({ follow: 1, follow_status: 2 })}>{noun}</Button>
        : <Button icon={<Check size={16} />} aria-haspopup="menu" onClick={(e) => openMenu(e.currentTarget, [
          ...STATUS.map((x) => ({ label: x.label, on: us.follow_status === x.v, onClick: () => onStatus({ follow_status: x.v }) })),
          { sep: true, label: '' }, { label: `取消${noun}`, danger: true, onClick: () => onStatus({ follow: 0 }) },
        ])}>已{noun} · {STATUS.find((x) => x.v === us.follow_status)?.label ?? '在看'}<ChevronDown size={14} /></Button>}
    </div>
  </div>
}

function Desc({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  return <section className={s.desc}>
    <Fold open={open} lines={3} className="selectable">{text}</Fold>
    {text.length > 70 && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '收起简介' : '展开简介'}</button>}
  </section>
}

function Others({ season }: { season: Season }) {
  const [all, setAll] = useState(false), head = useRef<HTMLHeadingElement>(null)
  const list = season.seasons ?? []
  if (list.length < 2) return null
  const at = Math.max(0, list.findIndex((x) => x.season_id === season.season_id))
  const start = Math.max(0, Math.min(at - 1, list.length - 5))
  const row = (x: (typeof list)[number]) => <button key={x.season_id} className={s.other} aria-current={x.season_id === season.season_id} onClick={() => x.season_id !== season.season_id && nav.go('season', { seasonId: x.season_id })}>
    <Img src={x.cover} w={44} h={58} className={s.otherCover} />
    <span><b className="clamp1">{x.season_title}</b><small>{x.season_id === season.season_id ? '正在看' : x.new_ep?.index_show}</small></span>
  </button>
  return <section className={s.block}>
    <h2 ref={head}>同系列<small className="num">{list.length}</small></h2>
    {/* 收起时露的是当前这部附近的 5 部，前后各收一段 */}
    <div><Fold open={all} back={head}>{list.slice(0, start).map(row)}</Fold>{list.slice(start, start + 5).map(row)}<Fold open={all} back={head}>{list.slice(start + 5).map(row)}</Fold></div>
    {list.length > 5 && <Button small kind="ghost" aria-expanded={all} onClick={() => setAll(!all)}>{all ? '收起' : `展开全部 ${list.length} 部`}</Button>}
  </section>
}

function Cast({ title, text }: { title: string; text?: string }) {
  const [all, setAll] = useState(false), head = useRef<HTMLHeadingElement>(null)
  const lines = castLines(text)
  if (!lines.length) return null
  const row = (l: (typeof lines)[number], i: number) => l.role ? <div key={i}><dt>{l.role}</dt><dd className="selectable">{l.name}</dd></div> : <div key={i} data-solo><dd className="selectable">{l.name}</dd></div>
  return <section className={s.block}>
    <h2 ref={head}>{title}</h2>
    <div><dl className={s.cast}>{lines.slice(0, 6).map(row)}</dl>{lines.length > 6 && <Fold open={all} back={head}><dl className={s.cast} data-rest>{lines.slice(6).map(row)}</dl></Fold>}</div>
    {lines.length > 6 && <Button small kind="ghost" aria-expanded={all} onClick={() => setAll(!all)}>{all ? '收起' : '展开全部'}</Button>}
  </section>
}

/** 看过的集：上次看到之前的正片 + 本机记下的看完过的集 */
function useWatched(sid: number, main: Episode[], us: UserStatus): Set<number> {
  const [local, setLocal] = useState<number[]>([])
  useEffect(() => {
    let dead = false, seen: number[] = []
    const key = 'pgc-watched-' + sid
    const loaded = window.bili.store.get<number[]>(key).then((v) => { seen = v ?? []; if (!dead) setLocal(seen) })
    const off = usePlayer.subscribe((p) => {
      const t = p.target
      if (t?.seasonId !== sid || !t.epId || p.duration < 30 || p.time / p.duration < 0.9 || seen.includes(t.epId)) return
      const ep = t.epId
      void loaded.then(() => { if (seen.includes(ep)) return; seen = [...seen, ep]; setLocal(seen); void window.bili.store.set(key, seen) })
    })
    return () => { dead = true; off() }
  }, [sid])
  return useMemo(() => {
    const set = new Set(local)
    const at = main.findIndex((e) => epId(e) === us.progress?.last_ep_id)
    for (let i = 0; i < at; i++) set.add(epId(main[i]))
    return set
  }, [local, main, us.progress?.last_ep_id])
}
