import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { BellOff, Copy, EllipsisVertical, MessageSquare, ThumbsUp, Trash2 } from 'lucide-react'
import { A, api } from '@/lib/api'
import { ago, count, dateTime } from '@/lib/format'
import { nav } from '@/lib/nav'
import { openLink } from '@/lib/link'
import { useMe } from '@/lib/me'
import { Avatar, Button, Dialog, Empty, ErrorState, IconButton, Img, LoadMore, Skeleton, confirm, openMenu, toast, type MenuItem } from '@/ui'
import { Editor } from '@/features/comments/Editor'
import { openImages } from '@/features/viewer'
import { noticeTokens } from './content'
import { likeComment, muteLike, openTarget, removeNotice, replyComment, useDone, useFeed, type FeedUser, type LikeItem, type Row, type Sys } from './feeds'
import { Rich, Tokens } from './Rich'
import s from './messages.module.css'

const Rows = ({ n = 8 }: { n?: number }) => <>{Array.from({ length: n }, (_, i) => <div key={i} className={s.row}><Skeleton w={40} h={40} style={{ flex: 'none', borderRadius: '50%' }} /><div className={s.main}><Skeleton w="30%" /><Skeleton w="50%" h={12} style={{ marginTop: 8 }} /><Skeleton w="90%" style={{ marginTop: 12 }} /></div><Skeleton w={80} h={50} r="var(--r-md)" /></div>)}</>
/** 点行内空白处跳转；选中文字、点按钮和链接时不跳 */
const press = (f: () => void) => (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest('button, a, textarea, input, [contenteditable]') && !String(getSelection() ?? '')) f() }
const Name = ({ u }: { u: FeedUser }) => <button type="button" className={s.name} onClick={() => nav.go('space', { mid: u.mid })}>{u.nickname}</button>
const del = (kind: 'like' | 'reply' | 'at', id: number, many: boolean): MenuItem => ({ label: '删除通知', icon: <Trash2 size={16} />, danger: true, onClick: async () => { if (await confirm({ title: '删除这条通知？', body: many ? '它和同一批的几条评论是一起通知的，会一起删除。评论本身不受影响。' : '只删除通知，评论本身不受影响。', ok: '删除', danger: true })) void removeNotice(kind, id) } })
/** 右侧小封面，和点整行去同一个地方 */
const Cover = ({ src, title, onClick }: { src?: string; title: string; onClick(): void }) => (src ? <button type="button" className={s.cov} aria-label={title || '查看原内容'} title={title} onClick={onClick}><Img src={src} w={80} h={50} /></button> : null)
/** 第一行是谁，第二行做了什么、什么时候；新消息的点挂在头像角上，不推动文字 */
const Meta = ({ what, time, children }: { what: ReactNode; time: number; children?: ReactNode }) => <p className={s.meta}><span className="clamp1">{what}</span><time className="num" title={dateTime(time)}>{ago(time)}</time>{children}</p>
const More = ({ items }: { items: MenuItem[] }) => <IconButton small label="更多" className={s.tiny} onClick={(e) => openMenu(e.currentTarget, items)}><EllipsisVertical size={16} /></IconButton>
const context = (items: MenuItem[]) => (e: React.MouseEvent) => { if (String(getSelection() ?? '')) return; e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, items) }

/** 长评论先收到 8 行，免得一条占满整屏 */
function Long({ children }: { children: ReactNode }) {
  const el = useRef<HTMLParagraphElement>(null), [long, setLong] = useState(false), [all, setAll] = useState(false)
  useLayoutEffect(() => { const e = el.current!; if (!all) setLong(e.scrollHeight > e.clientHeight + 4) })
  return <><p ref={el} className={s.text + ' selectable'} data-all={all || undefined}>{children}</p>{long && <button type="button" className={s.expand} aria-expanded={all} onClick={() => setAll(!all)}>{all ? '收起' : '展开全文'}</button>}</>
}
function Notice({ r, kind, fresh, many }: { r: Row; kind: 'reply' | 'at'; fresh: boolean; many: boolean }) {
  const i = r.item, [open, setOpen] = useState(false)
  const liked = useDone((x) => x.like[i.source_id]) ?? i.like_state === 1, mine = useDone((x) => x.reply[i.source_id])
  const go = () => openTarget(i), danmu = i.type === 'danmu'
  // 楼中楼里的「回复 @我 :」和上面的「回复了我的评论」是同一句话，去掉
  const me = useMe(), mention = `回复 @${me?.uname} :`
  const content = i.source_content.startsWith(mention) ? i.source_content.slice(mention.length).trimStart() : i.source_content
  const verb = kind === 'at' ? `在${i.business}里 @ 了我` : i.type === 'reply' ? '回复了我的评论' : danmu ? '回复了我的弹幕' : `评论了我的${i.business || '内容'}`
  const quote = i.type === 'reply' ? i.target_reply_content || i.root_reply_content || (kind === 'reply' ? i.title : '') : ''
  // 有被回复的原话就引原话，没有才引标题；标题始终在封面的提示里
  const title = i.title || i.desc || '', ref = quote || title
  const items: MenuItem[] = [{ label: '复制内容', icon: <Copy size={16} />, onClick: () => void window.bili.clipboard.writeText(i.source_content).then(() => toast('已复制')) }, del(kind, r.id, many)]
  return <article className={s.row} onClick={press(go)} onContextMenu={context(items)}>
    <span className={s.ava} data-fresh={fresh || undefined}><Avatar src={r.user.avatar} size={40} mid={r.user.mid} name={r.user.nickname} /></span>
    <div className={s.main}>
      <Name u={r.user} /><Meta what={verb} time={r.time} />
      <Long><Rich text={content || '（没有文字内容）'} /></Long>
      {!!r.pictures?.length && <div className={s.pics}>{r.pictures.map((p, n) => <button type="button" key={p} aria-label="查看图片" onClick={() => openImages(r.pictures!, n)}><Img src={p} w={72} h={72} /></button>)}</div>}
      {ref && <p className={s.quote}><span className="clamp2"><Rich text={ref} /></span></p>}
      {mine?.map((t, n) => <p key={n} className={s.quote}><span className="clamp2">我：<Rich text={t} /></span></p>)}
      <footer>
        {!i.hide_reply_button && !danmu && <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}><MessageSquare size={16} />回复</button>}
        {!i.hide_like_button && !danmu && <button type="button" aria-pressed={liked} onClick={() => void likeComment(i, !liked)}><ThumbsUp size={16} fill={liked ? 'currentColor' : 'none'} />{liked ? '已赞' : '赞'}</button>}
        {r.rest > 0 && <button type="button" onClick={go}>还有 {r.rest} 条没能列出，去评论区看</button>}
        <More items={items} />
      </footer>
      {open && <div className={s.editor}><Editor autoFocus placeholder={`回复 @${r.user.nickname}`} onCancel={() => setOpen(false)} onSend={async (d) => { await replyComment(r, d); setOpen(false); toast('已回复') }} /></div>}
    </div>
    <Cover src={i.image} title={title} onClick={go} />
  </article>
}
const Fail = ({ q }: { q: { error: unknown; refetch(): unknown } }) => <div className={s.mid}><ErrorState small error={q.error} onRetry={() => void q.refetch()} /></div>
const None = ({ title, children }: { title: string; children?: ReactNode }) => <div className={s.mid}><Empty small title={title}>{children && <p>{children}</p>}</Empty></div>
export function Notices({ kind }: { kind: 'reply' | 'at' }) {
  const q = useFeed(kind)
  if (q.error && !q.data) return <Fail q={q} />
  if (!q.data) return <div className={s.feed}><Rows /></div>
  if (!q.items.length) return kind === 'reply' ? <None title="还没有人回复你">你的视频、动态和评论收到回复后会出现在这里。</None> : <None title="还没有人 @ 你">别人在评论或动态里提到你时会出现在这里。</None>
  const n = new Map<number, number>(); for (const r of q.items) n.set(r.id, (n.get(r.id) ?? 0) + 1)
  return <div className={s.feed}>{q.items.map((r) => <Notice key={r.key} r={r} kind={kind} fresh={q.seen > 0 && r.time > q.seen} many={n.get(r.id)! > 1} />)}<LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} /></div>
}

function Likers({ x, onClose }: { x: LikeItem; onClose(): void }) {
  const q = useInfiniteQuery({ queryKey: ['messages', 'likers', x.id], initialPageParam: 1, queryFn: ({ pageParam }) => api.get<{ page: { is_end: boolean }; items: { user: FeedUser; like_time: number }[] }>(A + '/x/msgfeed/like_detail', { card_id: x.id, pn: pageParam, platform: 'web', build: 0, mobi_app: 'web' }), getNextPageParam: (l, _a, p) => (l.page?.is_end ? null : p + 1) })
  const list = q.data?.pages.flatMap((p) => p.items ?? []) ?? []
  return <Dialog open onClose={onClose} width={440} title={<>{count(x.counts)} 人赞了我的{x.item.business}</>}>
    {q.error && !q.data ? <ErrorState small error={q.error} onRetry={() => void q.refetch()} /> : <div className={s.likers}>{!q.data && <Rows n={5} />}{list.map((l) => <button type="button" key={l.user.mid} onClick={() => { onClose(); nav.go('space', { mid: l.user.mid }) }}><Avatar src={l.user.avatar} size={36} name={l.user.nickname} /><b className="clamp1">{l.user.nickname}</b><time className="num">{ago(l.like_time)}</time></button>)}{q.data && q.hasNextPage && <Button small busy={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>加载更多</Button>}</div>}
  </Dialog>
}
export function Likes() {
  const q = useFeed('like'), [who, setWho] = useState<LikeItem | null>(null)
  if (q.error && !q.data) return <Fail q={q} />
  if (!q.data) return <div className={s.feed}><Rows /></div>
  if (!q.items.length) return <None title="还没有收到赞">视频、动态和评论被点赞后会出现在这里。</None>
  return <div className={s.feed}>{q.items.map((x) => {
    const many = x.counts > 1, go = () => openTarget(x.item), title = x.item.title || x.item.desc || '内容已失效'
    const items: MenuItem[] = [{ label: x.notice_state ? '恢复提醒' : '这条不再提醒', icon: <BellOff size={16} />, onClick: () => void muteLike(x, !x.notice_state) }, del('like', x.id, false)]
    return <article key={x.id} className={s.row} onClick={press(go)} onContextMenu={context(items)}>
      <span className={s.ava} data-fresh={x.fresh || undefined}><button type="button" className={s.stack} data-many={many || undefined} aria-label={many ? '看看是谁赞的' : x.users[0]?.nickname} onClick={() => (many ? setWho(x) : nav.go('space', { mid: x.users[0].mid }))}>{x.users.slice(0, 2).map((u) => <Avatar key={u.mid} src={u.avatar} size={many ? 28 : 40} name={u.nickname} />)}</button></span>
      <div className={s.main}>
        <div className={s.names}>{x.users[0] && <Name u={x.users[0]} />}{many && <button type="button" className={s.name} onClick={() => setWho(x)}>等 {count(x.counts)} 人</button>}</div>
        <Meta what={`赞了我的${x.item.business}`} time={x.like_time}>{x.notice_state === 1 && <BellOff size={14} aria-label="不再提醒" />}<More items={items} /></Meta>
        <p className={s.quote}><span className="clamp2"><Rich text={title} /></span></p>
      </div>
      <Cover src={x.item.image} title={title} onClick={go} />
    </article> })}
    <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />{who && <Likers x={who} onClose={() => setWho(null)} />}</div>
}

const SysRow = ({ x }: { x: Sys }): ReactNode => <article className={s.sys}><h3>{x.title}</h3><time className="num">{dateTime(x.time)}</time><p className="selectable"><Tokens list={noticeTokens(x.content)} /></p>{x.card_link && <Button small onClick={() => void openLink(x.card_link)}>查看详情</Button>}</article>
export function System({ station }: { /** 全站群发大多是活动推广，默认不显示，开关在右上角菜单里 */ station: boolean }) {
  const q = useFeed('system')
  if (q.error && !q.data) return <Fail q={q} />
  if (!q.data) return <div className={s.feed}>{Array.from({ length: 5 }, (_, i) => <div key={i} className={s.sys}><Skeleton w="45%" /><Skeleton w="30%" h={12} style={{ marginTop: 8 }} /><Skeleton style={{ marginTop: 12 }} /><Skeleton w="70%" style={{ marginTop: 8 }} /></div>)}</div>
  const list = q.items.filter((x) => station || !x.is_station)
  if (!list.length && !q.hasNextPage) return <None title="没有系统通知" />
  return <div className={s.feed}>{list.map((x) => <SysRow key={x.cursor_str} x={x} />)}
    <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} endText={list.length ? '到底了' : ''} /></div>
}
