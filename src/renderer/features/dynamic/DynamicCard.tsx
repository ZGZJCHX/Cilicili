import { cssZoom } from '@/lib/settings'
import { memo, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, EllipsisVertical, EyeOff, Link2, Lock, Maximize2, MessageCircle, Forward, Pin, PinOff, ThumbsUp, Trash2, TriangleAlert, User, UserMinus, Users, X } from 'lucide-react'
import { A, api } from '@/lib/api'
import { count, dateTime } from '@/lib/format'
import { nav, useNav } from '@/lib/nav'
import { useMe } from '@/lib/me'
import { Avatar, IconButton, Img, Skeleton, confirm, cx, openMenu, toast, useScroller, type MenuItem } from '@/ui'
import { openComposer } from '@/features/composer'
import { Comments } from '@/features/comments/Comments'
import { Additional, Major, lockTag, when } from './Major'
import { Pics } from './Pics'
import { RichText } from './RichText'
import { Paragraphs } from './Paragraphs'
import { actionOf, authorOf, excerpt, https, isGone, isOwn, majorOf } from './model'
import { OpenCtx, follow, removeDynamic, toggleLike, useDyn } from './store'
import { isShown, useShown } from '@/lib/hidden'
import { usePins, type Pin as PinUp } from '@/lib/pins'
import { hideUp, togglePin } from '@/features/following/data'
import { ShownDialog } from '@/features/pins/ShownDialog'
import s from './dynamic.module.css'

export const OPUS_FEATURES = 'itemOpusStyle,listOnlyfans,opusBigCover,onlyfansVote,forwardListHidden,decorationCard,commentsNewVersion,onlyfansAssetsV2,ugcDelete,onlyfansQaCard'
/** 图文完整段落 */
export const useOpus = (id: string, on: boolean) => useQuery({ queryKey: ['opus', id], enabled: on, queryFn: () => api.get(A + '/x/polymer/web-dynamic/v1/opus/detail', { id, timezone_offset: -480, features: OPUS_FEATURES }, { wbi: true, referer: 'https://t.bilibili.com/' }) })

/** 超过 6 行折叠 */
function Clamp({ children, off, onMore }: { children: React.ReactNode; off?: boolean; onMore?(): void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false), [open, setOpen] = useState(false)
  const clamped = !off && !open
  useEffect(() => {
    const e = ref.current
    if (!e || !clamped) return
    const ro = new ResizeObserver(() => { if (e.clientHeight) setOver(e.scrollHeight - e.clientHeight > 2) })
    ro.observe(e)
    return () => ro.disconnect()
  }, [clamped, children])
  return <>
    <div ref={ref} className={cx(s.text, 'selectable', clamped && s.clamp)}>{children}</div>
    {(onMore || (!off && over)) && <button type="button" className={s.expand} onClick={(e) => { e.stopPropagation(); if (onMore && !over) onMore(); else setOpen(!open) }}>{open ? '收起' : over ? '展开' : '查看全文'}</button>}
  </>
}

/** 在旁边的阅读栏打开；没有阅读栏就去详情页 */
type Open = (item: any, comments?: boolean) => void
const cvidOf = (item: any) => (item?.type === 'DYNAMIC_TYPE_ARTICLE' && item.basic?.comment_type === 12 ? Number(item.basic.rid_str) : 0)

export const openDetail = (item: any) => { const cvid = cvidOf(item); if (cvid) nav.go('article', { cvid }); else nav.go('dynamic', { id: item.id_str }) }

/** 专栏摘要里的配图占位符不显示 */
const excerptOf = (sum: any): string => String(sum?.rich_text_nodes?.length ? sum.rich_text_nodes.map((n: any) => n.text).join('') : sum?.text ?? '').replace(/\[图片\]/g, '').trim()
function ArticleBlock({ item, opus, onOpen }: { item: any; opus: any; onOpen: Open }) {
  const cover = https(opus.pics?.[0]?.url)
  const open = (e: { stopPropagation(): void }) => { e.stopPropagation(); onOpen(item) }
  return <div className={s.article} data-plate="row" role="link" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter') open(e) }}><div className={s.articleLift} data-lift>
    <div className={s.articleBody}><h3 className="clamp2">{opus.title || '专栏'}</h3><p>{excerptOf(opus.summary)}</p></div>
    {cover && <Img src={cover} w={144} h={96} className={s.articleCover} />}
  </div></div>
}

/** 动态的内容部分，转发里的原动态也用它 */
function Body({ item, full, whole, onOpen }: { item: any; full?: boolean; /** 文字不折叠（详情里的转发原文） */ whole?: boolean; onOpen: Open }) {
  const dyn = item.modules?.module_dynamic ?? {}
  const major = majorOf(item), opus = major?.opus, only = !!item.basic?.is_only_fans
  const article = item.type === 'DYNAMIC_TYPE_ARTICLE'
  const detail = useOpus(item.id_str, !!full && !!opus)
  const modules: any[] = detail.data?.item?.modules ?? []
  const paras: any[] | undefined = modules.find((m) => m.module_type === 'MODULE_TYPE_CONTENT')?.module_content?.paragraphs
  const title: string = opus?.title || modules.find((m) => m.module_type === 'MODULE_TYPE_TITLE')?.module_title?.text
  const locked = opus && only && !opus.pics?.length && !opus.summary?.text
  return <>
    {dyn.topic && <button type="button" className={s.topic} onClick={(e) => { e.stopPropagation(); nav.go('search', { q: dyn.topic.name }) }}># {dyn.topic.name}</button>}
    {(dyn.desc?.text || dyn.desc?.rich_text_nodes?.length) ? <Clamp off={full || whole}><RichText nodes={dyn.desc.rich_text_nodes} fallback={dyn.desc.text} /></Clamp> : null}
    {opus && (article && !full ? <ArticleBlock item={item} opus={opus} onOpen={onOpen} /> : <>
      {title && <h3 className={cx(s.opusTitle, full && s.opusTitleFull, 'selectable')}>{title}</h3>}
      {full && paras ? <Paragraphs paras={paras} idPrefix={item.id_str} /> : <>
        {opus.summary?.text || opus.summary?.rich_text_nodes?.length ? <Clamp off={full || whole} onMore={opus.summary.has_more && !full ? () => onOpen(item) : undefined}><RichText nodes={opus.summary.rich_text_nodes} fallback={opus.summary.text} /></Clamp> : null}
        {full && detail.isLoading && opus.summary?.has_more ? <Skeleton h={120} style={{ borderRadius: 'var(--r-in)', marginTop: 12 }} /> : <Pics pics={opus.pics} />}
      </>}
      {locked && <div className={s.box}><Lock size={16} /><span>{major.blocked?.hint_message || '这条动态仅充电用户可见'}</span></div>}
    </>)}
    <Major major={major} full={full} />
    <Additional add={dyn.additional} dynId={item.id_str} />
  </>
}

function Origin({ item, full, onOpen }: { item: any; full?: boolean; onOpen: Open }) {
  const shown = useShown()
  if (isGone(item)) return <div className={s.origin}><div className={s.box}><Trash2 size={16} /><span>{majorOf(item)?.none?.tips || '原动态已删除'}</span></div></div>
  const a = authorOf(item), pgc = a.type === 'AUTHOR_TYPE_PGC'
  if (!shown.only && !isShown(shown, a.mid)) return <div className={s.origin}><div className={s.box}><EyeOff size={16} /><span>原动态来自你设了不看的 UP</span></div></div>
  return <div className={s.origin} onClick={(e) => { e.stopPropagation(); if (!window.getSelection()?.toString()) onOpen(item) }}>
    <div className={s.originHead}>
      <Avatar src={a.face} size={22} />
      <button type="button" className="clamp1" onClick={(e) => { e.stopPropagation(); if (pgc) nav.go('season', { seasonId: a.mid }); else if (a.mid) nav.go('space', { mid: a.mid }) }}>{a.name}</button>
      <span className="num">{when(a.pub_ts) || a.pub_time}</span>
      {item.basic?.is_only_fans && lockTag}
    </div>
    <Body item={item} whole={full} onOpen={onOpen} />
  </div>
}

const upMenu = (p: PinUp): MenuItem[] => {
  const pinned = usePins.getState().pins.some((x) => x.mid === p.mid)
  return [
    { label: '只看 TA', icon: <User size={16} />, onClick: () => nav.go('following', { mid: p.mid }) },
    { label: pinned ? '取消固定' : '固定到侧栏', icon: pinned ? <PinOff size={16} /> : <Pin size={16} />, onClick: () => togglePin(p) },
    { label: '不看 TA 的更新', icon: <EyeOff size={16} />, onClick: () => hideUp(p) },
  ]
}
interface CardProps { raw: any; /** 详情页展开全文 */ full?: boolean; onRemoved?(id: string): void; /** 放在阅读栏里：头部固定，带关闭、返回上一条、整页打开 */ reader?: { onClose(): void; onBack?(): void }; /** 正文下面的内容（评论区） */ children?: ReactNode }
function Card({ raw, full, onRemoved, reader, children }: CardProps) {
  const item = raw, id: string = item?.id_str ?? ''
  const me = useMe()
  const beside = useContext(OpenCtx), scroller = useScroller()
  const open: Open = (it, c) => (beside ? beside(it, id, c) : openDetail(it))
  const override = useDyn((x) => x.likes[id])
  const removed = useDyn((x) => !!x.removed[id])
  const a = authorOf(item)
  const isMuted = useShown((x) => !full && a.type === 'AUTHOR_TYPE_NORMAL' && !isShown(x, a.mid))
  // 特意打开某个 UP 的页面时照常显示，只在汇总的动态流里藏起来
  const onUpPage = useNav((x) => { const r = x.stack[x.index].route; return r.name === 'space' || (r.name === 'following' && !!r.params.mid) })
  const muted = isMuted && !onUpPage
  const [comments, setComments] = useState(false)
  const [picking, setPicking] = useState(false)
  const [following, setFollowing] = useState<boolean | null>(null)
  if (isGone(item)) return <article className={cx(s.card, full && s.flat)}><div className={s.box}><Trash2 size={16} /><span>{majorOf(item)?.none?.tips || '动态已删除'}</span></div>{reader && <button type="button" className={s.expand} onClick={reader.onClose}>关闭</button>}</article>
  if (removed || muted) return null

  const mod = item.modules ?? {}, stat = mod.module_stat ?? {}
  const pgc = a.type === 'AUTHOR_TYPE_PGC'
  const like = override ?? { on: !!stat.like?.status, count: stat.like?.count ?? 0 }
  const isFollowing = following ?? !!a.following
  const own = !!me && isOwn(item, me.mid)
  const link = `https://t.bilibili.com/${id}`
  const oid = item.basic?.comment_id_str, type = item.basic?.comment_type
  const openAuthor = () => (pgc ? nav.go('season', { seasonId: a.mid }) : nav.go('space', { mid: a.mid }))

  const del = async () => {
    if (!(await confirm({ title: '删除这条动态？', body: '删除后不能恢复。', ok: '删除', danger: true }))) return
    if (await removeDynamic(id)) onRemoved?.(id)
  }
  const menu = (): MenuItem[] => [
    { label: '复制链接', icon: <Link2 size={16} />, onClick: () => void window.bili.clipboard.writeText(link).then(() => toast('已复制链接')) },
    ...(own ? [{ sep: true, label: '' }, { label: '删除动态', icon: <Trash2 size={16} />, danger: true, onClick: () => void del() }] : [
      ...(pgc || !a.mid ? [] : [
        { sep: true, label: '' },
        ...upMenu({ mid: a.mid, name: a.name, face: a.face }),
        ...(isFollowing ? [{ label: '取消关注', icon: <UserMinus size={16} />, onClick: () => void follow(a.mid, a.name, false, setFollowing) }] : []),
      ]),
      { label: '选择显示哪些 UP', icon: <Users size={16} />, onClick: () => setPicking(true) },
    ]),
  ]
  const forward = () => openComposer({ repost: { id, author: a.name, text: excerpt(item) } })
  const action = actionOf(item)
  const toComments = (e: React.MouseEvent) => {
    const box = scroller.current, to = (e.currentTarget.closest('[data-detail]') ?? e.currentTarget.closest('article'))?.querySelector('[data-comments]')
    if (box && to) box.scrollTo({ top: box.scrollTop + (to.getBoundingClientRect().top - box.getBoundingClientRect().top) / cssZoom() - (reader ? 64 : 4 + parseFloat(getComputedStyle(box).scrollPaddingTop || '12')), behavior: 'smooth' })
  }
  const interact = mod.module_interaction?.items?.[0]

  return <article className={cx(s.card, full && s.flat, reader && s.inReader)} data-article={item.type === 'DYNAMIC_TYPE_ARTICLE' || undefined} onContextMenu={(e) => { if (window.getSelection()?.toString()) return; e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, menu()) }}>
    {mod.module_tag?.text && <span className={s.tag}>{mod.module_tag.text}</span>}
    <header className={s.head}>
      {reader?.onBack && <IconButton label="返回上一条" onClick={reader.onBack}><ArrowLeft size={20} /></IconButton>}
      <button type="button" className={s.face} aria-label={`${a.name} 的主页`} onClick={openAuthor}><Avatar src={a.face} size={40} /></button>
      <div className={s.who}>
        <button type="button" className={cx(s.name, 'clamp1')} onClick={openAuthor}>{a.name}</button>
        <div className={s.time}>
          {full ? <span className="num">{a.pub_ts && Number(a.pub_ts) ? dateTime(Number(a.pub_ts)) : a.pub_time}</span> : <button type="button" className="num" data-open="" title="看全文和评论" onClick={() => open(item)}>{when(a.pub_ts) || a.pub_time}</button>}
          {action && <span>{action}</span>}
          {item.basic?.is_only_fans && lockTag}
        </div>
      </div>
      <IconButton label="更多" onClick={(e) => openMenu(e.currentTarget, menu())}><EllipsisVertical size={20} /></IconButton>
      {reader && <><IconButton label="整页打开" onClick={() => openDetail(item)}><Maximize2 size={16} /></IconButton><IconButton label="关闭" onClick={reader.onClose}><X size={20} /></IconButton></>}
    </header>
    <div className={s.content} data-click={!full || undefined} onClick={(e) => { if (!full && !window.getSelection()?.toString() && !(e.target as HTMLElement).closest('button,a,[role=link],[role=dialog]')) open(item) }}>
      {mod.module_dispute && <div className={s.warn}><TriangleAlert size={16} /><span>{mod.module_dispute.title || mod.module_dispute.desc}</span></div>}
      <Body item={item} full={full} onOpen={open} />
      {item.type === 'DYNAMIC_TYPE_FORWARD' && <Origin item={item.orig} full={full} onOpen={open} />}
      {interact && !full && <div className={cx(s.interact, 'clamp1')}><RichText nodes={interact.desc?.rich_text_nodes} fallback={interact.desc?.text} /></div>}
    </div>
    <footer className={s.foot}>
      <button type="button" disabled={stat.forward?.forbidden} onClick={forward} aria-label="转发"><Forward size={16} /><span className="num">{stat.forward?.count ? count(stat.forward.count) : '转发'}</span></button>
      <button type="button" disabled={stat.comment?.forbidden || !oid} aria-label="评论" aria-expanded={full || beside ? undefined : comments} data-on={(!beside && comments) || undefined}
        onClick={(e) => (full ? toComments(e) : beside ? open(item, true) : setComments(!comments))}><MessageCircle size={16} /><span className="num">{stat.comment?.count ? count(stat.comment.count) : '评论'}</span></button>
      <button type="button" disabled={stat.like?.forbidden} data-liked={like.on || undefined} data-pop={(override?.on) || undefined} aria-pressed={like.on} aria-label="点赞" onClick={() => void toggleLike(id, like)}><ThumbsUp size={16} fill={like.on ? 'currentColor' : 'none'} /><span className="num">{like.count ? count(like.count) : '点赞'}</span></button>
    </footer>
    {!full && !beside && comments && oid && <div className={s.comments}>
      <div className={s.commentBox}><Comments oid={oid} type={type} upMid={pgc ? undefined : a.mid} /></div>
      <div className={s.commentFoot}><button type="button" onClick={() => openDetail(item)}>在详情页查看</button><button type="button" onClick={() => setComments(false)}>收起评论</button></div>
    </div>}
    {children}
    <ShownDialog open={picking} onClose={() => setPicking(false)} />
  </article>
}
/** 一条动态的卡片，关注页、用户空间、动态详情共用。raw 是 web-dynamic 接口里的 item 原样。 */
export const DynamicCard = memo(Card)
