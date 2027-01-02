import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Ellipsis, ThumbsDown, ThumbsUp } from 'lucide-react'
import { A, api } from '@/lib/api'
import { ago, count, dateTime, img } from '@/lib/format'
import { nav } from '@/lib/nav'
import { openImages } from '@/features/viewer'
import { Avatar, Button, Fold, IconButton, Spinner, cx, openMenu, toast, type MenuItem } from '@/ui'
import { resize, sizeOf } from '@/ui/Fold'
import { bounce } from './bounce'
import { Editor } from './Editor'
import { RichText } from './RichText'
import { isLong } from './parse'
import { loggedIn, pin, remove, send, useCtx, useLocal, vote } from './store'
import type { Picture, Reply, SubData } from './types'
import s from './comments.module.css'

export const SUB_SIZE = 10
export const subKey = (type: number, oid: string, root: string, pn: number) => ['reply-sub', type, oid, root, pn]
export const fetchSub = (type: number, oid: string, root: string, pn: number) => api.get<SubData>(A + '/x/v2/reply/reply', { type, oid, root, pn, ps: SUB_SIZE })

export function Pictures({ list }: { list: Picture[] }) {
  const urls = list.map((p) => p.img_src.replace(/^http:/, 'https:'))
  const one = list.length === 1
  return <div className={s.pics} data-n={one ? 1 : list.length === 2 || list.length === 4 ? 2 : 3}>{list.map((p, i) => {
    const r = (p.img_height || 1) / (p.img_width || 1), long = r > 2.5
    // 单图按原比例，长图只露上半截
    const w = one ? Math.min(long ? 180 : 320, Math.max(100, p.img_width, 0), Math.max(100, 280 / r)) : 112
    const h = one ? Math.round(Math.min(280, w * r)) : 112
    return <button type="button" key={i} aria-label={`查看第 ${i + 1} 张图`} style={one ? { width: long ? 180 : w, height: 'auto', aspectRatio: `${long ? 180 : w} / ${h}` } : undefined} onClick={() => openImages(urls, i)}>
      <img src={p.img_width > 0 ? `${urls[i]}@${one ? 640 : 240}w_${one ? Math.round(640 * Math.min(r, 1.6)) : 240}h_1e_1c.webp` : urls[i]} alt="" loading="lazy" decoding="async" />
      {long && <span>长图</span>}{/\.gif$/i.test(urls[i]) && <span>动图</span>}
    </button>
  })}</div>
}

function menuFor(c: ReturnType<typeof useCtx>, r: Reply, pinned: boolean, near?: HTMLElement): MenuItem[] {
  const mine = r.mid_str === String(c.myMid), up = !!c.myMid && c.myMid === c.upMid
  const sel = String(getSelection() ?? '')
  return [
    ...(sel ? [{ label: '复制选中文字', onClick: () => window.bili.clipboard.writeText(sel) }] : []),
    { label: '复制评论', onClick: () => window.bili.clipboard.writeText(r.content.message).then(() => toast('已复制')) },
    { label: '查看 ' + r.member.uname, onClick: () => nav.go('space', { mid: Number(r.member.mid) }) },
    ...(up && r.root_str === '0' ? [{ label: pinned ? '取消置顶' : '置顶', onClick: () => pin(c, r, !pinned) }] : []),
    ...(c.myMid && !mine ? [{ label: '举报', onClick: () => c.report(r) }] : []),
    ...(c.myMid && (mine || up) ? [{ label: '删除', danger: true, onClick: () => remove(c, r, near) }] : []),
  ]
}

/** 单条评论。sub = 楼中楼里的小号样式 */
export const Item = memo(function Item({ r, sub, pinned = false, hl, onReply, inThread }: { r: Reply; sub?: boolean; pinned?: boolean; hl?: boolean; onReply?(r: Reply): void; inThread?: boolean }) {
  const c = useCtx()
  const local = useLocal((x) => x.vote[r.rpid_str]), gone = useLocal((x) => !!x.gone[r.rpid_str])
  const [full, setFull] = useState(false), [over, setOver] = useState(true) // 字数只是估的，刚好放得下时不给“展开”
  const el = useRef<HTMLDivElement>(null), more = useRef<HTMLButtonElement>(null)
  // 定位：滚到中间。上方内容这时可能还在撑高，稍后再对一次
  const done = useRef(false), [flash, setFlash] = useState(false)
  useEffect(() => {
    if (!hl || done.current) return
    const go = () => el.current?.scrollIntoView({ block: 'center' })
    go(); setFlash(true)
    const a = setTimeout(go, 120), b = setTimeout(go, 500), d = setTimeout(() => { setFlash(false); done.current = true }, 2400)
    return () => { clearTimeout(a); clearTimeout(b); clearTimeout(d) }
  }, [hl])
  if (gone) return null
  const action = local?.action ?? r.action, like = local?.like ?? r.like
  const m = r.member, lv = m.level_info?.current_level
  const long = isLong(r.content.message, sub ? 6 : 8, sub ? c.cols * .75 : c.cols)
  const rc = r.reply_control
  const talk = sub && !inThread && r.dialog_str !== '0' && r.parent_str !== r.root_str
  const note = rc?.is_note_v2 && r.dynamic_id_str && r.dynamic_id_str !== '0' ? () => nav.go('dynamic', { id: r.dynamic_id_str! }) : rc?.is_note && r.note_cvid_str && r.note_cvid_str !== '0' ? () => nav.go('article', { cvid: Number(r.note_cvid_str) }) : null
  const praise = [
    r.up_action?.like && 'UP 主觉得很赞', r.up_action?.reply && !sub && 'UP 主回复过',
    ...(r.card_label?.map((l) => l.text_content).filter((t) => !/UP主(觉得很赞|回复)/.test(t)) ?? []),
  ].filter(Boolean)
  const who = <span className={s.who}>
    <button type="button" className={cx(s.name, 'clamp1')} onClick={() => nav.go('space', { mid: Number(m.mid) })}>{m.uname}</button>
    {lv !== undefined && <span className={cx(s.lv, 'num')} title={m.is_senior_member ? '硬核会员' : `等级 ${lv}`}>LV{lv}{m.is_senior_member ? '+' : ''}</span>}
    {Number(m.mid) === c.upMid && <span className={s.up}>UP</span>}
    {!sub && m.fans_detail?.medal_name && <span className={s.medal}>{m.fans_detail.medal_name}</span>}
    {pinned && <span className={s.pin}>置顶</span>}
  </span>
  const text = <>{sub && who}<RichText content={r.content} onSeek={c.onSeek} /></>
  return <div ref={el} className={s.item} data-sub={sub || undefined} data-flash={flash || undefined} data-rpid={r.rpid_str} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); openMenu({ x: e.clientX, y: e.clientY }, menuFor(c, r, pinned, more.current ?? undefined)) }}>
    <Avatar src={m.avatar} size={sub ? 24 : 40} mid={Number(m.mid)} name={m.uname} />
    <div className={s.body}>
      {!sub && who}
      {long ? <Fold open={full} lines={sub ? 4 : 6} back={el} onOver={setOver} className={cx(s.text, 'selectable')}>{text}</Fold> : <div className={cx(s.text, 'selectable')}>{text}</div>}
      {long && (over || full) && <button type="button" className={s.fold} aria-expanded={full} onClick={() => setFull(!full)}>{full ? '收起' : '展开全文'}</button>}
      {!!r.content.pictures?.length && <Pictures list={r.content.pictures} />}
      {note && <button type="button" className={s.fold} onClick={note}>查看完整笔记</button>}
      <div className={s.foot}>
        <time className="num" title={dateTime(r.ctime)}>{ago(r.ctime)}</time>
        {rc?.location && <span title={rc.location}><em>IP属地 </em>{rc.location.replace(/^IP属地[：:]\s*/, '')}</span>}
        <button type="button" className={s.act} aria-label="点赞" aria-pressed={action === 1} onClick={(e) => { if (action !== 1 && c.myMid) bounce(e.currentTarget); void vote(c, r, 1) }}><ThumbsUp size={16} fill={action === 1 ? 'currentColor' : 'none'} />{like > 0 && <span className="num">{count(like)}</span>}</button>
        <button type="button" className={s.act} aria-label="点踩" aria-pressed={action === 2} onClick={() => void vote(c, r, 2)}><ThumbsDown size={16} fill={action === 2 ? 'currentColor' : 'none'} /></button>
        {onReply && <button type="button" className={s.act} onClick={() => { if (loggedIn(c)) onReply(r) }}>回复</button>}
        {talk && <button type="button" className={s.act} onClick={() => c.showDialog(r)}>查看对话</button>}
      </div>
      {praise.length > 0 && <div className={s.praise}>{praise.join(' · ')}</div>}
    </div>
    <button ref={more} type="button" className={cx(s.act, s.more)} aria-label="更多操作" onClick={(e) => openMenu(e.currentTarget, menuFor(c, r, pinned, e.currentTarget))}><Ellipsis size={16} /></button>
  </div>
})

/** 一层楼：根评论 + 楼中楼 + 回复框 */
export const Floor = memo(function Floor({ r, pinned, focus }: { r: Reply; pinned?: boolean; focus?: { rpid: string; page: number } }) {
  const c = useCtx()
  const gone = useLocal((x) => !!x.gone[r.rpid_str])
  const added = useLocal((x) => x.subs[r.rpid_str])
  const goneCount = useLocal((x) => [...(r.replies ?? []), ...(x.subs[r.rpid_str] ?? [])].filter((y) => x.gone[y.rpid_str]).length)
  const [page, setPage] = useState(focus?.page ?? 0) // 0 = 只看预览
  const [to, setTo] = useState<Reply | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const q = useQuery({ queryKey: subKey(c.type, c.oid, r.rpid_str, page), queryFn: () => fetchSub(c.type, c.oid, r.rpid_str, page), enabled: page > 0, placeholderData: (p) => p })
  // 换成一页、翻页、收起：内容是整个换掉的，从换之前的高度长过去。内容变短、开头已经滚出上边时把它带回来
  const top = useRef<HTMLDivElement>(null), from = useRef<ReturnType<typeof sizeOf>>(null)
  const go = (n: number) => { from.current?.stop(); from.current = list.current && sizeOf(list.current); setPage(n) }
  useLayoutEffect(() => {
    if (!from.current || !list.current || (page > 0 && (!q.data || q.isPlaceholderData))) return
    resize(list.current, from.current, page ? list.current : top.current); from.current = null
  }, [page, q.data, q.isPlaceholderData])
  // 没加载成、或整层卸掉：记着的位置作废
  const drop = () => { from.current?.stop(); from.current = null }
  useEffect(() => { if (q.error) drop() }, [q.error]); useEffect(() => drop, [])
  if (gone) return null
  const preview = r.replies ?? []
  const shown = page && q.data ? (q.data.replies ?? []) : preview
  const extra = (added ?? []).filter((a) => !shown.some((x) => x.rpid_str === a.rpid_str))
  const total = Math.max(q.data?.page.count ?? r.rcount, preview.length) + (added?.length ?? 0) - goneCount
  const pages = Math.ceil((q.data?.page.count ?? r.rcount) / SUB_SIZE)
  return <div ref={top} className={s.floor}>
    <Item r={r} pinned={pinned} hl={focus?.rpid === r.rpid_str} onReply={setTo} />
    {(shown.length + extra.length > 0 || total > 0) && <div ref={list} className={s.subs} data-busy={(page > 0 && q.isPlaceholderData) || undefined}>
      {[...shown, ...extra].map((x) => <Item key={x.rpid_str} r={x} sub hl={focus?.rpid === x.rpid_str} onReply={setTo} />)}
      {page > 0 && !q.data && q.isFetching ? <div className={s.subbar}><Spinner size={16} />正在加载回复</div> : null}
      {page > 0 && q.error ? <div className={s.subbar}>回复没能加载<Button small onClick={() => q.refetch()}>重试</Button></div> : null}
      {page === 0 ? total > preview.length + (added?.length ?? 0) - goneCount && <div className={s.subbar}><button type="button" className={s.fold} onClick={() => go(1)}>查看全部 {count(total)} 条回复</button></div>
        : q.data && <div className={s.subbar}>
          <span className="num">共 {count(total)} 条</span>
          {pages > 1 && <>
            <IconButton small label="上一页" disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft size={16} /></IconButton>
            <label className="num">第 <input key={page} defaultValue={page} aria-label="页码" inputMode="numeric" onKeyDown={(e) => { if (e.key === 'Enter') { const n = Math.min(pages, Math.max(1, Math.floor(Number(e.currentTarget.value)) || page)); e.currentTarget.value = String(n); go(n) } }} /> / {pages} 页</label>
            <IconButton small label="下一页" disabled={page >= pages} onClick={() => go(page + 1)}><ChevronRight size={16} /></IconButton>
          </>}
          <button type="button" className={s.fold} onClick={() => go(0)}>收起</button>
        </div>}
    </div>}
    <Fold open={!!to}>{to && <div className={s.reply}>
      <Editor key={to.rpid_str} autoFocus draftKey={`reply:${to.rpid_str}`} placeholder={`回复 @${to.member.uname}`} onCancel={() => setTo(null)}
        onSend={async (d) => { await send(c, d, r, to); setTo(null) }} />
    </div>}</Fold>
  </div>
})
