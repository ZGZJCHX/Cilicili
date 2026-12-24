import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { MessageSquare } from 'lucide-react'
import { A, ApiError, api } from '@/lib/api'
import { count } from '@/lib/format'
import { useMe } from '@/lib/me'
import { nav, useNav } from '@/lib/nav'
import { player, usePlayer } from '@/lib/player-bus'
import { queryClient } from '@/lib/query'
import { Button, Dialog, Empty, ErrorState, LoadMore, Skeleton, Spinner, toast, toastError } from '@/ui'
import { Editor } from './Editor'
import { Floor, Item, SUB_SIZE, fetchSub, subKey } from './Floor'
import { CommentsCtx, makeStore, send, useCtx, useLocal, type Ctx } from './store'
import type { MainData, Reply, SubData } from './types'
import s from './comments.module.css'

/** 通用评论区：视频、动态、专栏、番剧共用。跟随外层 <Page> 滚动，不自带滚动条。 */
export interface CommentsProps { /** 外面已经有"评论 数量"标签时，不再重复标题 */ hideTitle?: boolean; oid: number | string; type: number; /** UP 主 mid，用来标"UP" */ upMid?: number; /** 定位并高亮这条评论 */ focus?: { root: number; rpid: number } }

export function Comments(p: CommentsProps) {
  return <Section key={`${p.type}:${p.oid}`} {...p} />
}

const closed = (e: unknown) => e instanceof ApiError && (e.code === 12002 || e.code === 12061)

/**
 * 找到目标回复在楼中楼的第几页。楼里按发布时间排（rpid 不是递增的），
 * 所以先用 seek_rpid 拿到目标的发布时间再二分；拿不到就从头翻。
 */
async function locate(type: number, oid: string, root: string, rpid: string): Promise<{ root: Reply; page: number; rpid: string }> {
  const get = (pn: number) => queryClient.fetchQuery({ queryKey: subKey(type, oid, root, pn), queryFn: () => fetchSub(type, oid, root, pn) })
  const first: SubData = await get(1)
  if (rpid === root) return { root: first.root, page: 0, rpid }
  const has = (d: SubData) => !!d.replies?.some((x) => x.rpid_str === rpid)
  if (has(first)) return { root: first.root, page: 1, rpid }
  const pages = Math.ceil(first.page.count / SUB_SIZE)
  const seek = await api.get<MainData>(A + '/x/v2/reply/wbi/main', { oid, type, mode: 3, seek_rpid: rpid, pagination_str: '{"offset":""}', plat: 1, web_location: 1315875 }, { wbi: true }).catch(() => null)
  const time = [...(seek?.top_replies ?? []), ...(seek?.replies ?? [])].flatMap((r) => r.replies ?? []).find((r) => r.rpid_str === rpid)?.ctime
  if (time) {
    let lo = 2, hi = pages
    while (lo <= hi) {
      const pn = (lo + hi) >> 1, d = await get(pn), l = d.replies ?? []
      if (has(d)) return { root: first.root, page: pn, rpid }
      if (l.length && time < l[0].ctime) hi = pn - 1
      else if (l.length && time > l[l.length - 1].ctime) lo = pn + 1
      else break
    }
  }
  for (let pn = 2; pn <= Math.min(pages, 60); pn++) if (has(await get(pn))) return { root: first.root, page: pn, rpid }
  toast('这条回复可能已经删除')
  return { root: first.root, page: 1, rpid }
}

function Section({ oid, type, upMid, focus, hideTitle }: CommentsProps) {
  const id = String(oid)
  const me = useMe()
  const [mode, setMode] = useState(3)
  const [store, setStore] = useState(makeStore)
  const [dialog, showDialog] = useState<Reply | null>(null)
  const [report, setReport] = useState<Reply | null>(null)
  const q = useInfiniteQuery({
    queryKey: ['reply-main', type, id, mode],
    initialPageParam: '',
    queryFn: ({ pageParam }) => api.get<MainData>(A + '/x/v2/reply/wbi/main', { oid: id, type, mode, pagination_str: JSON.stringify({ offset: pageParam }), plat: 1, web_location: 1315875 }, { wbi: true }),
    getNextPageParam: (last) => (last.cursor.is_end || !last.replies?.length ? undefined : last.cursor.pagination_reply?.next_offset),
  })
  const first = q.data?.pages[0]
  const up = upMid ?? first?.upper?.mid ?? 0
  // 换排序时列表重新取，总数和输入框沿用上一次的，不跟着消失再出现
  const last = useRef(first)
  if (first) last.current = first
  const meta = last.current

  // 定位的那一层单独取，放在列表最前面；换排序后就不再置前
  const root = focus ? String(focus.root || focus.rpid) : ''
  const target = focus ? String(focus.rpid) : ''
  const [dropped, setDropped] = useState('')
  const wanted = !!focus && dropped !== target
  const f = useQuery({ queryKey: ['reply-focus', type, id, root, target], queryFn: () => locate(type, id, root, target), enabled: wanted, retry: 0 })
  useEffect(() => { if (wanted && f.error) toastError(new Error('没找到要定位的评论，可能已经删除')) }, [f.error])
  const found = wanted ? f.data : undefined

  // 只在视频页、且播放器放的是这个视频时，时间戳可以点
  const playing = usePlayer((x) => (type === 1 && x.target && String(x.target.aid) === id ? x.target.cid : 0))
  const onSeek = useMemo(() => playing ? (sec: number, part?: number) => {
    const { stack, index } = useNav.getState(), route = stack[index].route
    if (part && route.name === 'video' && part !== (route.params.p ?? 1)) nav.replace('video', { ...route.params, cid: undefined, reply: undefined, p: part, t: sec })
    else player.seek(sec)
  } : undefined, [playing])

  const box = useRef<HTMLElement>(null), [cols, setCols] = useState(46)
  useLayoutEffect(() => { const e = box.current!, f = () => { if (e.clientWidth) setCols(e.clientWidth <= 540 ? 22 : 46) }; f(); const ro = new ResizeObserver(f); ro.observe(e); return () => ro.disconnect() }, [])

  const ctx = useMemo<Ctx>(() => ({ oid: id, type, upMid: up, myMid: me?.mid ?? 0, store, cols, onSeek, showDialog, report: setReport }), [id, type, up, me?.mid, store, cols, onSeek])

  const [pinned, list] = useMemo(() => {
    const top = first?.top_replies ?? []
    const seen = new Set(top.map((r) => r.rpid_str))
    const out: Reply[] = []
    for (const page of q.data?.pages ?? []) for (const r of page.replies ?? []) if (!seen.has(r.rpid_str) && !r.invisible) { seen.add(r.rpid_str); out.push(r) }
    return [top, out]
  }, [q.data])

  return <CommentsCtx value={ctx}>
    <section ref={box} className={s.root} aria-label="评论">
      <header className={s.head}>
        {!hideTitle && <h2>评论{!!meta?.cursor.all_count && <small className="num" title={String(meta.cursor.all_count)}>{count(meta.cursor.all_count)}</small>}</h2>}
        <div role="tablist" aria-label="排序" className={s.sort}>{([[3, '最热'], [2, '最新']] as const).map(([v, l]) => <button key={v} type="button" role="tab" aria-selected={mode === v} onClick={() => { if (mode === v) return; setMode(v); setStore(makeStore()); setDropped(target) }}>{l}</button>)}</div>
      </header>
      {closed(q.error) ? <Empty small title="评论区已关闭">作者或 B 站关闭了这里的评论。</Empty> : <>
        {meta && <Composer closedInput={meta.control?.input_disable || meta.config?.read_only} placeholder={meta.control?.root_input_text} images={meta.control?.upload_picture_icon_state !== 0} draftKey={`root:${type}:${id}`} />}
        {wanted && f.isLoading && <div className={s.locating}><Spinner size={16} />正在定位评论</div>}
        {!first ? (q.error ? <ErrorState small error={q.error} onRetry={() => q.refetch()} /> : <Ghost />) : wanted && f.isLoading ? <Ghost /> : <>
          {found && <Floor key={'f' + found.rpid} r={found.root} pinned={pinned.some((r) => r.rpid_str === found.root.rpid_str)} focus={{ rpid: found.rpid, page: found.page }} />}
          <List pinned={pinned} list={list} skip={found?.root.rpid_str} />
          <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => q.fetchNextPage()} endText={list.length + pinned.length > 3 ? '没有更多评论了' : ''} />
        </>}
      </>}
    </section>
    {dialog && <Thread r={dialog} onClose={() => showDialog(null)} />}
    {report && <Report r={report} onClose={() => setReport(null)} />}
  </CommentsCtx>
}

function List({ pinned, list, skip }: { pinned: Reply[]; list: Reply[]; skip?: string }) {
  const top = useLocal((x) => x.top), mine = useLocal((x) => x.roots), gone = useLocal((x) => x.gone)
  const pins = top === undefined ? pinned : top ? [top] : []
  const taken = new Set([skip, ...pins.map((r) => r.rpid_str), ...mine.map((r) => r.rpid_str)])
  // 取消置顶的那条放回列表最前
  const back = top === undefined ? [] : pinned.filter((r) => r.rpid_str !== top?.rpid_str && r.rpid_str !== skip)
  const rest = [...back, ...list.filter((r) => !taken.has(r.rpid_str))]
  if (![...mine, ...pins, ...rest].some((r) => !gone[r.rpid_str]) && !skip) return <Empty small title="还没有评论">发第一条评论吧。</Empty>
  return <>
    {/* 刚发的放最上面，挨着输入框，一眼能看到 */}
    {mine.map((r) => <Floor key={r.rpid_str} r={r} pinned={top?.rpid_str === r.rpid_str} />)}
    {pins.filter((r) => r.rpid_str !== skip && !mine.some((x) => x.rpid_str === r.rpid_str)).map((r) => <Floor key={r.rpid_str} r={r} pinned />)}
    {rest.map((r) => <Floor key={r.rpid_str} r={r} />)}
  </>
}

function Composer({ closedInput, placeholder, images, draftKey }: { closedInput?: boolean; placeholder?: string; images: boolean; draftKey: string }) {
  const c = useCtx(), me = useMe()
  if (closedInput) return <p className={s.locked}>这里暂时不能发评论。</p>
  if (!me) return <div className={s.composer}><Skeleton w={40} h={40} style={{ borderRadius: '50%' }} /><Skeleton h={40} style={{ borderRadius: 'var(--r-in)' }} /></div>
  if (!me.isLogin) return <p className={s.locked}>登录后可以发评论<Button small onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></p>
  return <div className={s.composer}>
    <img className={s.myface} src={me.face.replace(/^http:/, 'https:') + '@80w_80h.webp'} alt="" />
    <Editor draftKey={draftKey} placeholder={placeholder || '发一条友善的评论'} allowImages={images} onSend={(d) => send(c, d)} />
  </div>
}

const Ghost = () => <div aria-busy>{Array.from({ length: 6 }, (_, i) => <div key={i} className={s.floor}><div className={s.item}><Skeleton w={40} h={40} style={{ borderRadius: '50%' }} /><div className={s.body}><Skeleton w={130} /><Skeleton w={`${92 - (i % 3) * 14}%`} style={{ marginTop: 8 }} />{i % 2 === 0 && <Skeleton w="56%" style={{ marginTop: 8 }} />}<Skeleton w={180} h={10} style={{ marginTop: 12 }} /></div></div></div>)}</div>

interface DialogData { replies: Reply[] | null; cursor: { max_floor?: number; pagination_reply?: { next_offset?: string } }; dialog?: { max_floor?: number } }
/** 一组对话：两个人来回回复的那条链 */
function Thread({ r, onClose }: { r: Reply; onClose(): void }) {
  const c = useCtx()
  const q = useInfiniteQuery({
    queryKey: ['reply-dialog', c.type, c.oid, r.root_str, r.dialog_str],
    initialPageParam: '',
    queryFn: ({ pageParam }) => api.get<DialogData>(A + '/x/v2/reply/dialog/cursor', { oid: c.oid, type: c.type, root: r.root_str, dialog: r.dialog_str, size: 20, pagination_str: pageParam ? JSON.stringify({ offset: pageParam }) : undefined }),
    getNextPageParam: (l) => (!l.replies?.length || (l.cursor.max_floor ?? 0) >= (l.dialog?.max_floor ?? 0) ? undefined : l.cursor.pagination_reply?.next_offset),
  })
  const list = q.data?.pages.flatMap((p) => p.replies ?? []) ?? []
  return <Dialog open title="查看对话" width={680} onClose={onClose}>
    {!q.data ? (q.error ? <ErrorState small error={q.error} onRetry={() => q.refetch()} /> : <Ghost />) : list.length ? <div className={s.thread}>
      {list.map((x) => <Item key={x.rpid_str} r={x} sub inThread />)}
      {q.hasNextPage && <div className={s.subbar}><Button small busy={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>加载更多</Button></div>}
    </div> : <Empty small title="这段对话已经没有内容了" />}
  </Dialog>
}

const REASONS: [number, string][] = [[1, '垃圾广告'], [2, '色情'], [3, '刷屏'], [4, '引战'], [5, '剧透'], [7, '人身攻击'], [8, '和视频无关'], [9, '违法违规'], [10, '低俗'], [12, '赌博诈骗'], [13, '传播不实信息'], [15, '侵犯隐私'], [0, '其他']]
function Report({ r, onClose }: { r: Reply; onClose(): void }) {
  const c = useCtx()
  const [reason, setReason] = useState<number | null>(null)
  const [text, setText] = useState('')
  const [block, setBlock] = useState(false)
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true)
    try {
      await api.post(A + '/x/v2/reply/report', { type: c.type, oid: c.oid, rpid: r.rpid_str, reason, content: reason === 0 ? text.trim() : '', add_blacklist: block, gaia_source: 'main_web' })
      toast('已举报'); onClose()
    } catch (e) { toastError(e); setBusy(false) }
  }
  return <Dialog open title="举报评论" width={460} onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" busy={busy} disabled={reason === null || (reason === 0 && !text.trim())} onClick={submit}>举报</Button></>}>
    <p className={s.quoted}>{r.member.uname}：{r.content.message}</p>
    <div className={s.reasons} role="radiogroup" aria-label="举报原因">{REASONS.map(([v, l]) => <button type="button" role="radio" key={v} aria-checked={reason === v} onClick={() => setReason(v)}>{l}</button>)}</div>
    {reason === 0 && <textarea className={s.why} autoFocus maxLength={200} placeholder="说明哪里有问题" value={text} onChange={(e) => setText(e.target.value)} />}
    <label className={s.block}><input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} />同时拉黑这个用户</label>
  </Dialog>
}
