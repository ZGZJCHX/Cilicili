import { Activity, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, Copy, GitFork, Info, Lock, PanelRightClose, PanelRightOpen, TriangleAlert } from 'lucide-react'
import { A, ApiError, api } from '@/lib/api'
import { bv2av } from '@/lib/bvid'
import { count, dateTime } from '@/lib/format'
import { openLink, resolveLink } from '@/lib/link'
import { nav } from '@/lib/nav'
import { useMe } from '@/lib/me'
import { player, usePlayer } from '@/lib/player-bus'
import type { Routes, VideoItem } from '@/lib/types'
import { Button, Empty, ErrorState, IconButton, Img, Page, Skeleton, Tabs, VideoCard, cx, hang, toast } from '@/ui'
import { PlayerSlot } from '@/features/player/PlayerSlot'
import { Comments } from '@/features/comments/Comments'
import { Actions } from './Actions'
import { Desc } from './Desc'
import { Episodes } from './Episodes'
import { Up } from './Up'
import { buildPlaylist, detailQuery, makeTarget, prefetch, relationQuery, toItem, useOverflow, webUrl, type View } from './data'
import s from './video.module.css'

export default function VideoPage({ bvid, cid, p, t, reply }: Routes['video']) {
  const me = useMe()
  const q = useQuery(detailQuery(bvid)), d = q.data, v = d?.View
  const rel = useQuery({ ...relationQuery(bvid), enabled: !!me?.isLogin }).data
  const redirect = v?.redirect_url ? resolveLink(v.redirect_url) : null
  const pl = useMemo(() => (v ? buildPlaylist(v) : null), [v?.bvid, v?.ugc_season, v?.pages])

  // 多P视频没指定看哪一P时，接着上次看的那一P
  const askLast = !!v && v.pages.length > 1 && !cid && !p
  const last = useQuery({ queryKey: ['video-last', bvid], enabled: askLast, staleTime: 0, retry: false, queryFn: () => api.get<{ last_play_cid: number }>(A + '/x/player/wbi/v2', { bvid, cid: v!.cid }, { wbi: true }).then((x) => x?.last_play_cid ?? 0) })
  const has = (c?: number) => v?.pages.find((x) => x.cid === c)?.cid
  const curCid = !v ? cid : has(cid) ?? (p ? v.pages[p - 1]?.cid : undefined) ?? (askLast && last.isPending ? undefined : has(last.data) ?? v.pages[0]?.cid ?? v.cid)
  const part = v?.pages.find((x) => x.cid === curCid)

  const [forced, force] = useState('')
  const locked = !!v?.is_upower_exclusive && !v.is_upower_play && !v.is_upower_preview && v.owner.mid !== me?.mid && forced !== bvid

  useEffect(() => { if (redirect) (nav.replace as any)(redirect.name, redirect.params) }, [redirect?.name])
  // 把实际播放的那一P写回地址，后退再回来时不会跳到别的P
  useEffect(() => { if (v && curCid && curCid !== cid && !redirect) nav.replace('video', { bvid, cid: curCid, t, reply }) }, [v?.bvid, curCid, cid])

  const played = useRef(0), usedT = useRef('')
  useEffect(() => {
    if (!curCid || locked || redirect || q.error) return
    const inList = (c?: number) => !!c && !!pl?.list.some((x) => x.cid === c)
    const cur = usePlayer.getState().target
    // 页面在后台时小窗已经连播到后面的集：跟过去，不要倒回来
    if (played.current === curCid && cur && cur.cid !== curCid && inList(cur.cid)) return nav.replace('video', { bvid: cur.bvid, cid: cur.cid })
    const key = `${curCid}:${t}`, start = usedT.current === key ? undefined : t
    usedT.current = key; played.current = curCid
    const i = pl?.list.findIndex((x) => x.cid === curCid) ?? -1
    if (cur?.cid === curCid && start !== undefined) player.seek(start)
    // 详情还没到就先按 cid 起播，到了再补标题和连播信息
    if (v && pl && i >= 0) player.play(makeTarget(pl.list, i, v.owner.name, start))
    else if (!v) player.play({ kind: 'video', bvid, aid: bv2av(bvid), cid: curCid, title: '', cover: '', start, route: { name: 'video', params: { bvid, cid: curCid } } })
    return usePlayer.subscribe((x, prev) => { if (x.target && x.target.cid !== curCid && prev.target?.cid === curCid && inList(x.target.cid)) nav.replace('video', { bvid: x.target.bvid, cid: x.target.cid }) })
  }, [bvid, curCid, t, v?.bvid, pl, locked, !!redirect, !!q.error])
  // 看不了的稿件：上一个视频也要停掉，不能在背后接着响
  useEffect(() => { if (((q.error && !d) || locked) && usePlayer.getState().target) player.close() }, [q.error, locked, bvid])

  const [tab, setTab] = useState<'intro' | 'comments'>(reply ? 'comments' : 'intro')
  useEffect(() => { if (reply) setTab('comments') }, [reply?.rpid])
  const intro = useRef<HTMLDivElement>(null), shown = useRef(bvid), lastPl = useRef(pl)
  // 换到别的视频才回到顶部；在同一个合集里换集时列表留在原处
  useEffect(() => { if (shown.current !== bvid) { shown.current = bvid; if (!lastPl.current?.list.some((x) => x.bvid === bvid)) intro.current?.scrollTo({ top: 0 }) } if (pl) lastPl.current = pl }, [bvid, pl])
  // 宽屏 = 收起面板，和播放器上的宽屏按钮是同一个开关
  const wide = usePlayer((x) => x.layout !== 'normal')
  const setWide = (y: boolean) => usePlayer.setState({ layout: y ? 'wide' : 'normal' })

  // 竖屏视频两边本来就空：窗口够宽时面板加宽，简介和评论并排
  const dim = part?.dimension ?? v?.dimension, tall = !!dim && (dim.rotate ? dim.width > dim.height : dim.height > dim.width)
  const both = useMedia('(min-width: 1890px)') && tall

  if (q.error && !d) return <div className={s.gone}><Gone error={q.error} bvid={bvid} retry={() => void q.refetch()} /></div>
  const related = d?.Related?.filter((r) => r.bvid && r.bvid !== bvid).map(toItem) ?? []
  return <div className={s.wrap} data-wide={wide || undefined} data-both={both || undefined}>
    <div className={s.stage}>{locked && v ? <Locked v={v} onForce={() => force(bvid)} /> : <PlayerSlot />}</div>
    {wide && <div className={s.unfold}><IconButton label="展开面板" onClick={() => setWide(false)}><PanelRightOpen size={20} /></IconButton></div>}
    <aside className={s.panel} aria-label="视频信息">
      <header className={s.phead}>{both ? <><h2>简介</h2><h2>评论{!!v?.stat.reply && <small className="num">{count(v.stat.reply)}</small>}</h2></> : <Tabs<'intro' | 'comments'> className={tab === 'comments' ? s.hot : undefined} value={tab} options={[{ value: 'intro', label: '简介' }, { value: 'comments', label: '评论', count: v?.stat.reply }]} onChange={setTab} />}<IconButton label="收起面板" onClick={() => setWide(true)}><PanelRightClose size={20} /></IconButton></header>
      <div className={s.pbody}>
        <Activity mode={both || tab === 'intro' ? 'visible' : 'hidden'}><Page pad={false} ref={intro}><div className={s.pad}>{v && d ? <>
          <Up key={v.owner.mid} d={d} rel={rel} />
          <div>
            {!!v.rights.is_stein_gate && <Note icon={<GitFork size={16} />} action="去网页端玩" onClick={() => window.bili.openExternal(webUrl(bvid))}>互动视频，这里只播放开头</Note>}
            {v.is_upower_exclusive && !locked && v.owner.mid !== me?.mid && !v.is_upower_play && <Note icon={<Lock size={16} />} action="去网页端充电" onClick={() => window.bili.openExternal(webUrl(bvid))}>充电专属，没充电只能试看</Note>}
            <Title key={bvid} text={v.title} />
            <Meta v={v} />
            {v.argue_info?.argue_msg && <Note warn icon={<TriangleAlert size={16} />} {...(v.argue_info.argue_link ? { action: '了解详情', onClick: () => void openLink(v.argue_info!.argue_link) } : {})}>{v.argue_info.argue_msg}</Note>}
            <Actions key={'a' + bvid} v={v} rel={rel} page={part?.page ?? 1} />
          </div>
          {!!pl && pl.list.length > 1 && curCid && <Episodes key={pl.season?.id ?? bvid} rows={pl.rows} season={pl.season} bvid={bvid} cid={curCid} rel={rel} />}
          <Desc key={'d' + bvid} v={v} seconds={part?.duration ?? v.duration} tags={d.Tags ?? []} />
          <RelatedList items={related} />
        </> : <PanelSkeleton />}</div></Page></Activity>
        <Activity mode={both || tab === 'comments' ? 'visible' : 'hidden'}><Page key={bvid} pad={false}><div className={s.pad}>{v && !redirect && <Comments hideTitle oid={v.aid} type={1} upMid={v.owner.mid} focus={reply} />}</div></Page></Activity>
      </div>
    </aside>
  </div>
}

/** 视口宽度条件；跨过界限才重绘 */
function useMedia(q: string) { return useSyncExternalStore((f) => { const m = matchMedia(q); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, () => matchMedia(q).matches) }

function Title({ text }: { text: string }) {
  const [el, ref] = useState<HTMLElement | null>(null), [open, set] = useState(false), over = useOverflow(el, text, open)
  return <div className={s.title}><h1 ref={ref} className={cx('selectable', !open && 'clamp2', hang(text))}>{text}</h1>{(over || open) && <button type="button" aria-expanded={open} onClick={() => set(!open)}>{open ? '收起' : '展开'}{open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</button>}</div>
}
/** 在看人数在播放器下方的弹幕栏里，这里不重复 */
function Meta({ v }: { v: View }) {
  const honor = v.honor_reply?.honor?.map((h) => h.desc).filter(Boolean) ?? []
  return <div className={s.meta}>
    <span><b className="num">{count(v.stat.view)}</b> 播放</span><span><b className="num">{count(v.stat.danmaku)}</b> 弹幕</span><span className="num">{dateTime(v.pubdate)}</span>
    <button type="button" title="复制 BV 号" onClick={() => window.bili.clipboard.writeText(v.bvid).then(() => toast('已复制 ' + v.bvid))}><span className="num">{v.bvid}</span><Copy size={14} /></button>
    {v.copyright === 2 ? <span>转载</span> : !!v.rights.no_reprint && <span title="未经作者授权，禁止转载">禁止转载</span>}
    {!!v.rights.is_cooperation && <span>合作视频</span>}
    {honor.slice(0, 1).map((h) => <span key={h} className={s.honor}>{h}</span>)}
  </div>
}
const Note = ({ icon, warn, action, onClick, children }: { icon: ReactNode; warn?: boolean; action?: string; onClick?(): void; children: ReactNode }) => <div className={s.note} data-warn={warn || undefined}>{icon}<span>{children}</span>{action && <button type="button" onClick={onClick}>{action}</button>}</div>
const Locked = ({ v, onForce }: { v: View; onForce(): void }) => <div className={s.locked}><Img src={v.pic} w={960} h={540} eager /><div><Lock size={28} /><h2>充电专属视频</h2><p>给 {v.owner.name} 充电后才能看</p><span><Button onClick={() => window.bili.openExternal(webUrl(v.bvid))}>去网页端充电</Button><Button kind="ghost" onClick={onForce}>已充电，直接播放</Button></span></div></div>
function Gone({ error, bvid, retry }: { error: unknown; bvid: string; retry(): void }) {
  const code = error instanceof ApiError ? error.code : 0
  const why = ({ [-404]: '视频不存在，或已经被删除', [-403]: '你没有权限看这个视频', 62002: '视频已失效，或被 UP 主设为不可见', 62004: '视频还在审核中', 62012: '视频仅 UP 主自己可见' } as Record<number, string>)[code]
  if (!why) return <ErrorState error={error} onRetry={retry} />
  return <Empty face="gone" title={why}><p className="num selectable">{bvid}</p><span className={s.goneBtns}><Button onClick={nav.back}>返回</Button><Button kind="ghost" onClick={() => window.bili.openExternal(webUrl(bvid))}>在浏览器中打开</Button></span></Empty>
}

function RelatedList({ items }: { items: VideoItem[] }) {
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  if (!items.length) return null
  // 鼠标停一下就先把详情取好，点进去直接显示
  const over = (id: string) => { clearTimeout(timer.current); timer.current = window.setTimeout(() => void prefetch(id), 120) }
  return <section className={s.related}><h2>相关推荐</h2><div className={s.rows}>{items.map((v) => <div key={v.bvid} onPointerEnter={() => over(v.bvid)} onPointerLeave={() => clearTimeout(timer.current)}><VideoCard v={v} layout="row" thumbWidth={152} /></div>)}</div></section>
}
const PanelSkeleton = () => <>
  <div className={s.upRow}><Skeleton w={44} h={44} style={{ flex: 'none', borderRadius: '50%' }} /><div style={{ flex: 1 }}><Skeleton w="50%" h={16} /><Skeleton w="80%" style={{ marginTop: 8 }} /></div></div>
  <div><Skeleton h={18} /><Skeleton w="60%" h={18} style={{ marginTop: 8 }} /><Skeleton w="75%" h={12} style={{ marginTop: 12 }} /><div className={s.acts}>{Array.from({ length: 6 }, (_, i) => <div key={i} className={s.actGhost}><Skeleton w={22} h={22} style={{ borderRadius: '50%' }} /><Skeleton w={30} h={10} /></div>)}</div></div>
  <div className={s.rows}>{Array.from({ length: 7 }, (_, i) => <div key={i} style={{ display: 'grid', gridTemplateColumns: '152px 1fr', gap: 12 }}><Skeleton h={86} style={{ borderRadius: 'var(--r-md)' }} /><div><Skeleton w="95%" /><Skeleton w="60%" style={{ marginTop: 8 }} /></div></div>)}</div>
</>
