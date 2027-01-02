import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { Ellipsis, MessageSquare, ThumbsUp, Trash2, Pin, Ban, Flag, EyeOff, Play } from 'lucide-react'
import { A, ApiError, api } from '@/lib/api'
import { ago, count, dateTime } from '@/lib/format'
import { useMe } from '@/lib/me'
import { nav } from '@/lib/nav'
import { queryClient } from '@/lib/query'
import { Avatar, Button, Dialog, Empty, ErrorState, Fold, IconButton, Img, LoadMore, SearchInput, Select, Skeleton, Tabs, confirm, openMenu, toast, toastError, cx, hang } from '@/ui'
import { Editor, type EditorProps } from '@/features/comments/Editor'
import { openImages } from '@/features/viewer'
import { RichText, type RichContent } from '@/features/comments/RichText'
import { block, typing, useArcs, useBvid, postQuery, useEmotes, usePost, withEmotes, type Emotes } from './data'
import { mergeSorted, repliedByMe, repliedState } from './logic'
import { Rail, RailSelect } from './Rail'
import s from './cc.module.css'

interface C {
  rpid: string; oid: string; type: number; mid: number; root: string; parent: string; rcount: number
  ctime: number; like: number; action: number; top: boolean; fan: boolean; followed: boolean
  name: string; face: string; content: RichContent; toName?: string; toText?: RichContent
  title?: string; cover?: string; bvid?: string
  /** 在这里刚发出去的回复 */
  sent?: { rpid: string; content: RichContent }[]
  gone?: boolean
}
type Kind = 'all' | 'video' | 'post'
type View = 'todo' | 'all' | 'select'
type Order = 1 | 2 | 3
const TYPES: Record<Kind, number[]> = { all: [1, 11, 17, 12], video: [1], post: [11, 17, 12] }
const KIND_NAME: Record<number, string> = { 1: '视频', 11: '图文动态', 17: '动态', 12: '专栏' }

const PREFIX = /^回复 ?@([^:：]+?) ?[:：]\s*/
const conv = (r: any): C => {
  const p = r.parent_info, str = (x: unknown) => String(x ?? 0)
  const nested = str(r.parent) !== '0'
  let content: RichContent = r.content ?? { message: '' }, toName: string | undefined = p?.member?.uname
  // 楼中楼正文自带"回复 @某人 :"，标题行已经写了
  const m = nested ? PREFIX.exec(content.message) : null
  if (m) { content = { ...content, message: content.message.slice(m[0].length).trimStart() }; toName ??= m[1] }
  return {
    rpid: str(r.rpid), oid: str(r.oid), type: r.type, mid: Number(r.mid), root: str(r.root), parent: str(r.parent), rcount: r.rcount ?? 0,
    ctime: r.ctime, like: r.like ?? 0, action: r.action ?? 0, top: !!r.reply_control?.is_top, fan: !!r.member?.fans_detail || !!r.fansgrade, followed: !!r.reply_control?.followed,
    name: r.member?.uname ?? '', face: r.member?.avatar ?? '', content, toName: nested ? toName : undefined, toText: nested && p?.content ? { ...p.content, message: p.content.message.replace(PREFIX, '') } : undefined,
    title: r.title || undefined, cover: r.cover_url || undefined, bvid: r.bvid || undefined,
  }
}

interface Page { type: number; items: C[]; more: boolean; total: number; pn: number }
type Data = InfiniteData<Page[], unknown>

function useComments(kind: Kind, order: Order, keyword: string, bvid: string | undefined, on: boolean) {
  const types = bvid ? [1] : TYPES[kind]
  const key = ['cc', 'replies', types.join(), order, keyword, bvid ?? '']
  const fetchPage = async (type: number, pn: number): Promise<Page> => {
    const d = await api.get(A + '/x/v2/reply/up/fulllist', { order, type, pn, ps: 20, charge_plus_filter: false, keyword: keyword || undefined, bvid: type === 1 ? bvid : undefined })
    const items: C[] = (d.list ?? []).map(conv)
    return { type, pn, items, total: d.page.total, more: items.length > 0 && pn * d.page.size < d.page.total }
  }
  const sortKey = (c: C) => (order === 1 ? c.ctime : order === 2 ? c.like : c.rcount)
  const group = (pages: Page[][]) => types.map((t) => {
    const ps = pages.flat().filter((p) => p.type === t)
    return { type: t, items: ps.flatMap((p) => p.items), more: ps[ps.length - 1]?.more ?? false, pn: ps[ps.length - 1]?.pn ?? 0, total: ps[0]?.total ?? 0 }
  })
  const q = useInfiniteQuery({
    queryKey: key, enabled: on, staleTime: 5 * 60e3, initialPageParam: null as null | { type: number; pn: number },
    queryFn: async ({ pageParam }) => (pageParam ? [await fetchPage(pageParam.type, pageParam.pn)] : Promise.all(types.map((t) => fetchPage(t, 1)))),
    getNextPageParam: (_l, all) => { const g = group(all); const { next } = mergeSorted(g, sortKey); return next < 0 ? undefined : { type: g[next].type, pn: g[next].pn + 1 } },
  })
  const { list, total } = useMemo(() => {
    const g = group(q.data?.pages ?? [])
    const seen = new Set<string>()
    return { list: mergeSorted(g, sortKey).list.filter((c) => !seen.has(c.rpid) && !!seen.add(c.rpid)), total: g.reduce((n, x) => n + x.total, 0) }
  }, [q.data])
  return { q, list, total, key }
}

const REASONS: [number, string][] = [[1, '垃圾广告'], [2, '色情'], [3, '刷屏'], [4, '引战'], [5, '剧透'], [7, '人身攻击'], [8, '和视频无关'], [9, '违法违规'], [10, '低俗'], [12, '赌博诈骗'], [13, '传播不实信息'], [15, '侵犯隐私'], [0, '其他']]
function Report({ c, onClose }: { c: C; onClose(): void }) {
  const [reason, setReason] = useState<number | null>(null), [text, setText] = useState(''), [black, setBlack] = useState(false), [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try { await api.post(A + '/x/v2/reply/report', { type: c.type, oid: c.oid, rpid: c.rpid, reason, content: reason === 0 ? text.trim() : '', add_blacklist: black }); toast('已举报'); onClose() } catch (e) { toastError(e); setBusy(false) }
  }
  return <Dialog open title={`举报 ${c.name} 的评论`} width={460} onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" busy={busy} disabled={reason === null || (reason === 0 && !text.trim())} onClick={submit}>举报</Button></>}>
    <div className={s.reasons} role="radiogroup" aria-label="举报原因">{REASONS.map(([v, l]) => <button type="button" role="radio" key={v} aria-checked={reason === v} onClick={() => setReason(v)}>{l}</button>)}</div>
    {reason === 0 && <textarea className={s.why} autoFocus maxLength={200} placeholder="说明哪里有问题" aria-label="举报说明" value={text} onChange={(e) => setText(e.target.value)} />}
    <label className={s.check}><input type="checkbox" checked={black} onChange={(e) => setBlack(e.target.checked)} />同时拉黑这个用户</label>
  </Dialog>
}

async function goSource(c: C) {
  const root = Number(c.root !== '0' ? c.root : c.rpid), reply = { root, rpid: Number(c.rpid) }
  if (c.type === 1 && c.bvid) return nav.go('video', { bvid: c.bvid, reply })
  if (c.type === 17) return nav.go('dynamic', { id: c.oid, reply })
  if (c.type === 12) return nav.go('article', { cvid: Number(c.oid) })
  // 图文动态的评论区用的是相簿 id，要换成动态 id
  try { const { id } = await queryClient.fetchQuery(postQuery(c.type, c.oid)); nav.go('dynamic', { id, reply }) } catch (e) { toastError(e) }
}

interface Acts { like(c: C): void; reply(c: C | null): void; send(c: C, d: Parameters<EditorProps['onSend']>[0]): Promise<void>; remove(c: C, near?: HTMLElement): void; pin(c: C): void; more(c: C, el: HTMLElement): void; select(c: C, range: boolean): void; focus(c: C): void }

/** 来源：视频稿件用接口带的标题封面；图文动态接口不带，按评论区查一次正文和首图，免得满屏都叫"图文动态" */
function SourceLink({ c }: { c: C }) {
  const post = usePost(c.type, c.oid)
  const title = c.title ?? (post?.text || KIND_NAME[c.type]), cover = c.cover ?? post?.pic
  return <button type="button" className={s.source} title={`打开：${title}`} onClick={() => goSource(c)}>
    {cover ? <Img src={cover} w={136} h={77} className={s.srcCover} /> : !post && (c.type === 11 || c.type === 17) && <span className={s.srcCover} data-ph />}
    <span className={cx('clamp2', cover && hang(title))}>{title}</span>
  </button>
}

/** 长评论先收起，一条占满一屏就没法连续处理了 */
const isLong = (m: string) => m.length > 280 || m.split('\n').length > 6

const Row = memo(function Row({ c, me, state, todo, active, replying, selected, emotes, one, a }: { c: C; me: number; state: boolean | null; todo: boolean; active: boolean; replying: boolean; selected: boolean; emotes: Emotes; one: boolean; a: Acts }) {
  const mine = c.mid === me
  const [open, setOpen] = useState(false)
  const long = isLong(c.content.message), text = <RichText content={withEmotes(c.content, emotes)} />
  return <article className={s.row} data-rpid={c.rpid} data-replying={replying || undefined} data-active={active || undefined} data-selected={selected || undefined} data-one={one || undefined} onPointerDown={() => a.focus(c)}>
    <input type="checkbox" className={s.tick} aria-label={`选中 ${c.name} 的评论`} checked={selected} onChange={(e) => a.select(c, (e.nativeEvent as MouseEvent).shiftKey)} />
    <Avatar src={c.face} size={40} mid={c.mid} name={c.name} />
    <div className={s.body}>
      <div className={s.who}>
        <button type="button" className={cx(s.name, 'clamp1')} onClick={() => nav.go('space', { mid: c.mid })}>{c.name}</button>
        {mine && <span className={s.tag} data-kind="me">我</span>}
        {c.fan ? <span className={s.tag}>粉丝</span> : !mine && c.followed && <span className={s.tag}>已关注</span>}
        {c.toName && <span className={s.to}>回复 <b>{c.toName}</b></span>}
        <time className="num" title={dateTime(c.ctime)}>{ago(c.ctime)}</time>
        {c.top && <span className={s.tag}>置顶</span>}
        {!todo && !mine && state === false && <span className={s.todo}>还没回复</span>}
        {!mine && state === true && <span className={s.done}>已回复</span>}
      </div>
      {c.toText && <blockquote className={cx(s.quote, 'clamp2')}><RichText content={withEmotes(c.toText, emotes)} /></blockquote>}
      {long ? <Fold open={open || replying} lines={5} className={s.text}>{text}</Fold> : <div className={s.text}>{text}</div>}
      {long && !replying && <button type="button" className={s.fold} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '收起' : '展开全文'}</button>}
      {!!c.content.pictures?.length && <div className={s.pics}>{c.content.pictures.map((p, i) => <button type="button" key={i} aria-label="查看图片" onClick={() => openImages(c.content.pictures!.map((x) => x.img_src.replace(/^http:/, 'https:')), i)}><Img src={p.img_src} w={88} h={88} className={s.picimg} /></button>)}</div>}
      <div className={s.acts}>
        <button type="button" onClick={() => a.reply(replying ? null : c)} aria-expanded={replying}><MessageSquare size={16} />回复</button>
        <button type="button" onClick={() => a.like(c)} data-on={c.action === 1 || undefined} aria-pressed={c.action === 1}><ThumbsUp size={16} />{c.like ? <span className="num">{count(c.like)}</span> : '点赞'}</button>
        {c.root === '0' && <button type="button" onClick={() => a.pin(c)}><Pin size={16} />{c.top ? '取消置顶' : '置顶'}</button>}
        <button type="button" data-del onClick={(e) => a.remove(c, e.currentTarget)}><Trash2 size={16} />删除</button>
        {!mine && <IconButton small label="更多" onClick={(e) => a.more(c, e.currentTarget)}><Ellipsis size={16} /></IconButton>}
        {one && <button type="button" onClick={() => goSource(c)}><Play size={16} />在视频里看</button>}
        {c.rcount > 0 && <button type="button" className={s.sub} onClick={() => goSource(c)}>共 <span className="num">{c.rcount}</span> 条回复</button>}
      </div>
      {c.sent?.map((r) => <div key={r.rpid} className={s.sent}><b>我</b><RichText content={withEmotes(r.content, emotes)} /></div>)}
      <Fold open={replying}><div className={s.editor}><Editor autoFocus draftKey={'cc:' + c.rpid} placeholder={`回复 @${c.name}`} onCancel={() => a.reply(null)} onSend={(d) => a.send(c, d)} /></div></Fold>
    </div>
    {!one && <SourceLink c={c} />}
  </article>
})

const Loading = () => <>{Array.from({ length: 6 }, (_, i) => <div key={i} className={s.row}><Skeleton w={40} h={40} style={{ borderRadius: '50%' }} /><div className={s.body}><Skeleton w={220} /><Skeleton w="85%" style={{ marginTop: 12 }} /><Skeleton w="40%" style={{ marginTop: 8 }} /></div><Skeleton h={77} w={136} style={{ borderRadius: 'var(--r-md)' }} /></div>)}</>

export function Comments({ bvid: prop }: { bvid?: string }) {
  const me = useMe()?.mid ?? 0
  const emotes = useEmotes()
  const arcs = useArcs()
  const [bvid, pick] = useBvid(prop, 'comments')
  const [view, setViewRaw] = useState<View>(() => (localStorage.getItem('cc.view') === 'all' ? 'all' : 'todo'))
  const setView = (v: View) => { if (v !== 'select') localStorage.setItem('cc.view', v); setViewRaw(v) }
  const [kind, setKind] = useState<Kind>('all')
  const [order, setOrder] = useState<Order>(1)
  const [kw, setKw] = useState('')
  const [cur, setCur] = useState('')
  const [replying, setReplying] = useState('')
  const [sel, setSel] = useState<Set<string>>(() => new Set())
  const [reporting, setReporting] = useState<C | null>(null)
  // "待回复"只能在按时间、不带关键词的列表里判断准
  const todo = view === 'todo'
  const { q, list, total, key } = useComments(bvid ? 'video' : kind, todo ? 1 : order, todo ? '' : kw, bvid, view !== 'select')
  const complete = todo || (order === 1 && !kw)

  const mine = useMemo(() => repliedByMe(list, me), [list, me])
  const stateOf = (c: C) => (me ? repliedState(c, mine, complete) : null)
  // 正在回复或刚回复完的那条不立刻从"没回复"里消失
  const shown = list.filter((c) => !c.gone && (!todo || c.rpid === replying || (c.mid !== me && (stateOf(c) === false || !!c.sent))))
  // 待回复很少时不一口气翻完全部历史评论，每次最多自动找 5 页
  const [cap, setCap] = useState(5)
  const paused = todo && !!q.hasNextPage && shown.length < 8 && (q.data?.pages.length ?? 0) >= cap
  const chosen = shown.filter((c) => sel.has(c.rpid))

  const filterKey = key.join('|') + view
  const [seen, setSeen] = useState(filterKey)
  if (seen !== filterKey) { setSeen(filterKey); setSel(new Set()); setReplying(''); setCur(''); setCap(5) }

  const root = useRef<HTMLDivElement>(null)
  const rowEl = (rpid: string) => root.current?.querySelector<HTMLElement>(`[data-rpid="${rpid}"]`)
  const moveTo = (rpid: string) => { setCur(rpid); setReplying(''); rowEl(rpid)?.scrollIntoView({ block: 'nearest' }) }
  /** 当前这条要从列表里消失时，高亮挪到相邻的一条，键盘可以接着处理 */
  const leave = (ids: Set<string>) => {
    const i = shown.findIndex((c) => c.rpid === cur)
    if (i < 0 || !ids.has(cur)) return
    const n = shown.slice(i + 1).find((c) => !ids.has(c.rpid)) ?? shown.slice(0, i).reverse().find((c) => !ids.has(c.rpid))
    setCur(n?.rpid ?? '')
  }

  const qc = useQueryClient()
  const patch = (k: readonly unknown[], rpid: string, f: (c: C) => Partial<C>) => qc.setQueryData<Data>(k, (d) => d && { ...d, pages: d.pages.map((ps) => ps.map((p) => (p.items.some((c) => c.rpid === rpid) ? { ...p, items: p.items.map((c) => (c.rpid === rpid ? { ...c, ...f(c) } : c)) } : p))) })

  async function removeMany(cs: C[], near?: HTMLElement) {
    if (!cs.length || !(await confirm({ title: cs.length > 1 ? `删除这 ${cs.length} 条评论？` : '删除这条评论？', body: '删除后不能恢复。', ok: '删除', danger: true, near }))) return
    leave(new Set(cs.map((c) => c.rpid)))
    cs.forEach((c) => patch(key, c.rpid, () => ({ gone: true })))
    setSel(new Set())
    let done = 0
    // 批量接口一次只能是同一种类型
    for (const type of new Set(cs.map((c) => c.type))) {
      const g = cs.filter((c) => c.type === type)
      try { await api.post(A + '/x/v2/reply/del', { type, oid: g.map((c) => c.oid).join(), rpid: g.map((c) => c.rpid).join() }); done += g.length } catch (e) { g.forEach((c) => patch(key, c.rpid, () => ({ gone: false }))); toastError(e) }
    }
    if (done) toast(done > 1 ? `已删除 ${done} 条` : '已删除')
  }

  const anchor = useRef('')
  // 行组件 memo 过，回调对象保持不变，内部读最新值
  const latest = useRef<Acts>(null!)
  latest.current = {
    focus: (c) => setCur(c.rpid),
    reply: (c) => { setReplying(c?.rpid ?? ''); if (c) setCur(c.rpid) },
    async like(c) {
      const action = c.action === 1 ? 0 : 1
      patch(key, c.rpid, () => ({ action, like: c.like + (action ? 1 : -1) }))
      try { await api.post(A + '/x/v2/reply/action', { type: c.type, oid: c.oid, rpid: c.rpid, action }) } catch (e) { patch(key, c.rpid, () => ({ action: c.action, like: c.like })); toastError(e) }
    },
    async send(c, d) {
      const nested = c.root !== '0'
      const at: Record<string, number> = { ...d.atMap, ...(nested ? { [c.name]: c.mid } : {}) }
      const form: Record<string, unknown> = { type: c.type, oid: c.oid, root: nested ? c.root : c.rpid, parent: c.rpid, message: nested ? `回复 @${c.name} :${d.text}` : d.text, plat: 1, gaia_source: 'main_web' }
      if (Object.keys(at).length) form.at_name_to_mid = JSON.stringify(at)
      if (d.pictures.length) form.pictures = JSON.stringify(d.pictures)
      let res: any
      try { res = await api.post(A + '/x/v2/reply/add', form, { wbi: true }) } catch (e) {
        throw e instanceof ApiError && e.code === 12015 ? new ApiError(e.code, '发得太频繁，或需要验证码。过一会儿再试') : e
      }
      const content: RichContent = { ...(res?.reply?.content ?? {}), message: d.text }
      patch(key, c.rpid, (x) => ({ sent: [...(x.sent ?? []), { rpid: String(res?.reply?.rpid_str ?? Date.now()), content }] }))
      setReplying('')
      toast('回复已发送')
      // 发完自动走到下一条没回复的
      const next = shown.slice(shown.findIndex((x) => x.rpid === c.rpid) + 1).find((x) => x.mid !== me && !x.sent && stateOf(x) === false)
      if (next) { setCur(next.rpid); requestAnimationFrame(() => rowEl(next.rpid)?.scrollIntoView({ block: 'nearest' })) }
    },
    remove: (c, near) => void removeMany([c], near),
    async pin(c) {
      const on = !c.top
      patch(key, c.rpid, () => ({ top: on }))
      try { await api.post(A + '/x/v2/reply/top', { type: c.type, oid: c.oid, rpid: c.rpid, action: on ? 1 : 0 }); toast(on ? '已置顶' : '已取消置顶') } catch (e) { patch(key, c.rpid, () => ({ top: c.top })); toastError(e) }
    },
    more: (c, el) => openMenu(el, [
      { label: '复制评论', onClick: () => window.bili.clipboard.writeText(c.content.message).then(() => toast('已复制')) },
      {
        label: '隐藏评论', icon: <EyeOff size={16} />, onClick: async () => {
          leave(new Set([c.rpid]))
          patch(key, c.rpid, () => ({ gone: true }))
          const p = { type: c.type, oid: c.oid, rpid: c.rpid }
          try { await api.post(A + '/x/v2/reply/hide', p); toast('已隐藏', { action: { label: '撤销', onClick: () => api.post(A + '/x/v2/reply/show', p).then(() => patch(key, c.rpid, () => ({ gone: false })), toastError) } }) } catch (e) { patch(key, c.rpid, () => ({ gone: false })); toastError(e) }
        },
      },
      { label: '举报', icon: <Flag size={16} />, onClick: () => setReporting(c) },
      { label: '拉黑用户', icon: <Ban size={16} />, danger: true, onClick: () => void block(c.mid, c.name) },
    ]),
    select(c, range) {
      setSel((old) => {
        const n = new Set(old), on = !old.has(c.rpid)
        const i = shown.findIndex((x) => x.rpid === c.rpid), j = shown.findIndex((x) => x.rpid === anchor.current)
        for (const x of range && j >= 0 ? shown.slice(Math.min(i, j), Math.max(i, j) + 1) : [c]) on ? n.add(x.rpid) : n.delete(x.rpid)
        return n
      })
      anchor.current = c.rpid
    },
  }
  const acts = useMemo(() => new Proxy({} as Acts, { get: (_t, k: keyof Acts) => (...args: any[]) => (latest.current[k] as any)(...args) }), [])

  const keys = useRef<(e: KeyboardEvent) => void>(null!)
  keys.current = (e) => {
    if (typing(e) || view === 'select' || !root.current?.offsetParent) return
    const k = e.key.toLowerCase(), i = shown.findIndex((c) => c.rpid === cur), c = shown[i]
    if (k === 'j' || k === 'k') {
      e.preventDefault()
      const n = shown[i < 0 ? 0 : Math.max(0, Math.min(shown.length - 1, i + (k === 'j' ? 1 : -1)))]
      if (n) moveTo(n.rpid)
    } else if (c && k === 'r') { e.preventDefault(); acts.reply(c) }
    else if (c && k === 'l') { e.preventDefault(); acts.like(c) }
    else if (c && k === 'x') { e.preventDefault(); acts.select(c, e.shiftKey) }
    else if (c && k === 'o') { e.preventDefault(); void goSource(c) }
    else if (k === 'delete' && chosen.length) { e.preventDefault(); void removeMany(chosen) }
    else if (c && k === 'delete') { e.preventDefault(); acts.remove(c, rowEl(c.rpid)?.querySelector<HTMLElement>('[data-del]') ?? undefined) }
    else if (k === 'escape' && sel.size) { e.preventDefault(); setSel(new Set()) }
  }
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])

  const railProps = { ...arcs, bvid, onPick: pick, kind: 'reply' as const }
  const more = q.hasNextPage ? '+' : ''
  return <div ref={root} className={s.wrap}>
    <div className={s.layout}>
      <Rail {...railProps} />
      <div className={s.main}>
        <div className={s.toolbar}>
          <Tabs<View> value={view} options={[{ value: 'todo', label: '待回复' }, { value: 'all', label: '全部' }, { value: 'select', label: '待精选' }]} onChange={setView} />
          <RailSelect {...railProps} />
          {view !== 'select' && !bvid && <Select<Kind> label="类型" value={kind} options={[{ value: 'all', label: '全部' }, { value: 'video', label: '视频' }, { value: 'post', label: '图文' }]} onChange={setKind} />}
          {view === 'all' && <>
            <Select<Order> label="排序" value={order} options={[{ value: 1, label: '最近' }, { value: 2, label: '点赞最多' }, { value: 3, label: '回复最多' }]} onChange={setOrder} />
            <SearchInput className={s.search} placeholder="搜评论内容" defaultValue={kw} onSearch={setKw} />
          </>}
        </div>
        {view === 'select' ? <Selection bvid={bvid} arcs={arcs.arcs} /> : <>
          <div className={s.status}>
            {chosen.length ? <>
              <span>已选 <b className="num">{chosen.length}</b> 条</span>
              <Button small kind="danger" icon={<Trash2 size={16} />} onClick={() => removeMany(chosen)}>删除</Button>
              <Button small kind="ghost" onClick={() => setSel(new Set(shown.map((c) => c.rpid)))}>全选已加载</Button>
              <Button small kind="ghost" onClick={() => setSel(new Set())}>取消选择</Button>
            </> : <>
              <span className="num">{q.isPending ? '' : todo ? `待回复 ${shown.filter((c) => !c.sent).length}${more} 条，全部 ${total} 条` : `共 ${total} 条`}</span>
              <span className={s.keys}><span><kbd>J</kbd><kbd>K</kbd>上下</span><span><kbd>R</kbd>回复</span><span><kbd>L</kbd>点赞</span><span><kbd>O</kbd>打开</span><span><kbd>X</kbd>选中</span><span><kbd>Del</kbd>删除</span></span>
            </>}
          </div>
          {q.isPending ? <Loading /> : q.error && !list.length ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <>
            {shown.map((c) => <Row key={c.rpid} c={c} me={me} state={stateOf(c)} todo={todo} active={cur === c.rpid} replying={replying === c.rpid} selected={sel.has(c.rpid)} emotes={emotes} one={!!bvid} a={acts} />)}
            {!shown.length && !q.hasNextPage && (todo && list.length ? <Empty title="评论都回复过了"><Button onClick={() => setView('all')}>看全部评论</Button></Empty> : <Empty title={!todo && kw ? '没有搜到评论' : '还没有评论'}>{!todo && kw && <p>换个词试试，或者清空搜索。</p>}</Empty>)}
            {paused ? <div className={s.older}>最近 <span className="num">{list.length}</span> 条里{shown.length ? `有 ${shown.length} 条待回复` : '没有待回复的'}<Button small busy={q.isFetchingNextPage} onClick={() => { setCap(cap + 5); void q.fetchNextPage() }}>继续往前找</Button></div>
              : (shown.length > 0 || q.hasNextPage) && <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : null} onLoad={() => q.fetchNextPage()} />}
          </>}
        </>}
      </div>
    </div>
    {reporting && <Report c={reporting} onClose={() => setReporting(null)} />}
  </div>
}

/** 待精选：开了评论精选的稿件，观众的评论在这里等处理 */
function Selection({ bvid, arcs }: { bvid?: string; arcs: { bvid: string; aid: number; title: string }[] }) {
  const aid = arcs.find((a) => a.bvid === bvid)?.aid
  const q = useInfiniteQuery({
    queryKey: ['cc', 'selection', aid ?? 0], initialPageParam: 1,
    queryFn: ({ pageParam }) => api.get(A + '/x/v2/reply/up/selection/list', { business: 1, sort: 0, state: 0, level: 0, pn: pageParam, ps: 20, oid: aid }),
    getNextPageParam: (last: any, all) => (last.replies?.length && all.length * last.size < last.total ? all.length + 1 : undefined),
  })
  const [done, setDone] = useState<Set<string>>(() => new Set())
  const list: any[] = (q.data?.pages.flatMap((p: any) => p.replies ?? []) ?? []).filter((r: any) => !done.has(String(r.id)))
  const act = async (r: any, action: 1 | 2 | 3, near?: HTMLElement) => {
    if (action === 3 && !(await confirm({ title: '删除这条评论？', body: '删除后不能恢复。', ok: '删除', danger: true, near }))) return
    const id = String(r.id)
    setDone((x) => new Set(x).add(id))
    try { await api.post(A + '/x/v2/reply/up/selection/do', undefined, { json: { action, objects: [{ oid_str: r.oid_str, type: r.type, id: r.id }] }, csrf: 'query' }); toast(['已精选', '已忽略', '已删除'][action - 1]) } catch (e) { setDone((x) => { const n = new Set(x); n.delete(id); return n }); toastError(e) }
  }
  if (q.isPending) return <Loading />
  if (q.error && !list.length) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  return <>
    {!list.length && <Empty title="没有待精选的评论"><p>给稿件开启评论精选后，新评论会先到这里。</p></Empty>}
    {list.map((r) => <article key={String(r.id)} className={s.row}>
      <Avatar src={r.member?.avatar} size={40} name={r.member?.uname} />
      <div className={s.body}>
        <div className={s.who}><b className={s.name}>{r.member?.uname}</b>{!!r.ctime && <time className="num">{ago(r.ctime)}</time>}</div>
        <div className={s.text}><RichText content={r.content ?? { message: r.message ?? '' }} /></div>
        <div className={s.pick}><Button small onClick={() => act(r, 1)}>精选</Button><Button small kind="ghost" onClick={() => act(r, 2)}>忽略</Button><Button small kind="ghost" onClick={(e) => act(r, 3, e.currentTarget)}>删除</Button></div>
      </div>
      <span />
    </article>)}
    {list.length > 0 && <LoadMore more={!!q.hasNextPage} busy={q.isFetchingNextPage} onLoad={() => q.fetchNextPage()} />}
  </>
}
