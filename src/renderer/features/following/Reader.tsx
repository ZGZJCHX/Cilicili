/** 动态页的“流＋阅读栏”。容器够宽时点开的动态在右栏看全文、大图和评论；窄时照原来的方式打开详情页。 */
import { cssZoom } from '@/lib/settings'
import { createContext, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Comments } from '@/features/comments/Comments'
import { DynamicCard, OPUS_FEATURES } from '@/features/dynamic/DynamicCard'
import { authorOf, isGone } from '@/features/dynamic/model'
import { OpenCtx } from '@/features/dynamic/store'
import { A, api } from '@/lib/api'
import { nav, usePanel } from '@/lib/nav'
import { usePins } from '@/lib/pins'
import { Avatar, ErrorState, Page, Skeleton } from '@/ui'
import { usePortal } from './data'
import { useWidth } from './parts'
import s from './following.module.css'

const WIDE = 1040
/** path 是一层层点开的动态（点转发里的原文会往里走一层）；from 是流里被选中的那张卡 */
interface Sel { scope: string; from: string; path: any[]; /** 每次点“评论”加一，用来滚到评论区 */ comments: number }
/** 流里哪张卡是选中的 */
export const SelCtx = createContext('')
const covered = () => !!usePanel.getState().messages || !!document.querySelector('[role=dialog],[role=alertdialog],[role=menu]')

/** on = 要不要阅读栏；scope 变了（换筛选）就收起，换回来还在 */
export function Split({ on, scope, children }: { on: boolean; scope: string; children: ReactNode }) {
  const [box, width] = useWidth(), wide = on && width >= WIDE
  const [saved, setSel] = useState<Sel | null>(null)
  const sel = wide && saved?.scope === scope ? saved : null
  const open = useCallback((item: any, from: string, comments?: boolean) => setSel((p) => ({ scope, from, path: [item], comments: comments ? (p?.comments ?? 0) + 1 : 0 })), [scope])
  const deeper = useCallback((item: any, _: string, comments?: boolean) => setSel((p) => p && { ...p, path: [...p.path, item], comments: comments ? p.comments + 1 : 0 }), [])
  const back = () => setSel((p) => p && (p.path.length > 1 ? { ...p, path: p.path.slice(0, -1), comments: 0 } : null))
  const close = () => {
    setSel(null)
    if (sel) box.current?.querySelector<HTMLElement>(`[data-id="${sel.from}"] [data-open]`)?.focus({ preventScroll: true })
  }
  // Esc 只退一层：上面有菜单、弹窗、看图或正在打字时不管
  const step = useRef(close); step.current = sel && sel.path.length > 1 ? back : close
  useEffect(() => {
    if (!sel) return
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || covered() || (e.target as HTMLElement).closest?.('input,textarea,[contenteditable=true]')) return
      e.preventDefault(); step.current()
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  }, [!!sel])

  const top = sel?.path[sel.path.length - 1]
  return <div ref={box} className={s.split} data-wide={wide || undefined}>
    <OpenCtx value={wide ? open : null}><SelCtx value={sel?.from ?? ''}><div className={s.flow}>{children}</div></SelCtx></OpenCtx>
    {wide && <aside className={s.reader} aria-label={top ? '动态详情' : '正在直播和常看的 UP'}>
      {sel && top ? <OpenCtx value={deeper}><Reading key={sel.path.length + top.id_str} raw={top} comments={sel.comments} onClose={close} onBack={sel.path.length > 1 ? back : undefined} /></OpenCtx> : <Side />}
    </aside>}
  </div>
}

function Reading({ raw, comments, onClose, onBack }: { raw: any; comments: number; onClose(): void; onBack?(): void }) {
  // 转发里的原文没有点赞评论数，要单独取一次；流里的动态已经齐了
  const part = !raw.modules?.module_stat && !isGone(raw)
  const q = useQuery({ queryKey: ['dyn', raw.id_str], enabled: part, queryFn: () => api.get<{ item: any }>(A + '/x/polymer/web-dynamic/v1/detail', { id: raw.id_str, timezone_offset: -480, features: OPUS_FEATURES }, { referer: 'https://t.bilibili.com/' }) })
  const item = q.data?.item ?? raw, a = authorOf(item), b = item.basic
  const pane = useRef<HTMLDivElement>(null)
  useEffect(() => { const e = pane.current; if (e) { e.tabIndex = -1; e.focus({ preventScroll: true }) } }, [])
  // 点“评论”进来：全文和图片陆续撑开时一直对准评论区，用户一动就不再管
  useEffect(() => {
    const e = pane.current
    if (!comments || !e) return
    const go = () => { const to = e.querySelector('[data-comments]'); if (to) e.scrollTop += (to.getBoundingClientRect().top - e.getBoundingClientRect().top) / cssZoom() - 64 }
    const ro = new ResizeObserver(go), stop = () => ro.disconnect(), on = ['wheel', 'pointerdown', 'keydown'] as const
    go(); ro.observe(e.firstElementChild!)
    const t = setTimeout(stop, 2500)
    on.forEach((n) => e.addEventListener(n, stop, { passive: true }))
    return () => { stop(); clearTimeout(t); on.forEach((n) => e.removeEventListener(n, stop)) }
  }, [comments])
  return <Page pad={false} ref={pane}><div className={s.reading}>
    <DynamicCard raw={item} full onRemoved={onClose} reader={{ onClose, onBack }}>
      {part && q.isPending ? <Skeleton h={72} style={{ borderRadius: 'var(--r-in)', marginTop: 24 }} /> : q.error ? <ErrorState small error={q.error} onRetry={() => void q.refetch()} />
        : b?.comment_id_str && <div data-comments="" className={s.readComments}><Comments oid={b.comment_id_str} type={b.comment_type} upMid={a.type === 'AUTHOR_TYPE_PGC' ? undefined : Number(a.mid) || undefined} /></div>}
    </DynamicCard>
  </div></Page>
}

/** 没选中动态时：正在直播的关注、常看的 UP */
function Side() {
  const { data, isPending, error, refetch } = usePortal()
  const pins = usePins((x) => x.pins)
  // 固定的 UP 左边那张卡里已经有了，这里只放还没固定的
  const ups = useMemo(() => data?.ups.filter((u) => !pins.some((p) => p.mid === u.mid)) ?? [], [data, pins])
  return <div className={s.side}>
    <h2>正在直播</h2>
    {isPending ? Array.from({ length: 3 }, (_, i) => <div key={i} className={s.live}><Skeleton w={44} h={44} style={{ borderRadius: '50%' }} /><span><Skeleton w={120} /><Skeleton w={200} h={12} style={{ marginTop: 8 }} /></span></div>)
      : !data ? <ErrorState small error={error} onRetry={() => void refetch()} />
        : data.live.length ? data.live.map((l) => <button type="button" key={l.mid} className={s.live} onClick={() => nav.go('room', { id: l.room })}><Avatar src={l.face} size={44} /><span><b className="clamp1">{l.name}</b><small className="clamp1" title={l.title}>{l.title}</small></span></button>)
          : <p>关注的 UP 现在都没开播。</p>}
    {ups.length > 0 && <><h2>常看的 UP</h2><div className={s.ups}>{ups.map((u) => <button type="button" key={u.mid} aria-label={u.name + (u.fresh ? '，有新动态' : '')} onClick={() => nav.go('following', { mid: u.mid })}><span className={s.face}><Avatar src={u.face} size={48} />{u.fresh && <i title="有新动态" />}</span><small className="clamp1" title={u.name}>{u.name}</small></button>)}</div></>}
  </div>
}
