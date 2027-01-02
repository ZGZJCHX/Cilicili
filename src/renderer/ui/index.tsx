/** 通用组件。功能页面只从这里取，不要各写一套按钮、弹窗和卡片。 */
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Clock, Copy, RefreshCw, UserRound, EllipsisVertical, LoaderCircle, Search, X } from 'lucide-react'
import s from './ui.module.css'
import './glass'
import { count, duration, ago, img } from '@/lib/format'
import { ApiError, A, api } from '@/lib/api'
import type { VideoItem } from '@/lib/types'
import { nav, useHeader, type HeaderTab } from '@/lib/nav'
import { useStill } from '@/lib/idle'
import { bv2av } from '@/lib/bvid'
import { cssZoom } from '@/lib/settings'
import { useNow } from '@/lib/now'
import { TvFace, type Face } from './TvFace'
import { DmBoxIcon, PlayBoxIcon, UpIcon } from './icons'
import { flatNow } from './tilt'
import { useGhost } from './leave'
export { TvFace, DmBoxIcon, PlayBoxIcon, UpIcon }
export { Chev, Fold } from './Fold'
export { useSlot } from './Slot'
export { useGhost }

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ')

/** 元素位置，换算成界面缩放之前的像素：给 position: fixed 的浮层定位用 */
const rectOf = (e: HTMLElement) => { const r = e.getBoundingClientRect(), z = cssZoom(); return new DOMRect(r.x / z, r.y / z, r.width / z, r.height / z) }

// ---------- 按钮 ----------
type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'default' | 'primary' | 'ghost' | 'danger'; small?: boolean; busy?: boolean; icon?: ReactNode }
export function Button({ kind = 'default', small, busy, icon, children, className, disabled, ...p }: BtnProps) {
  return <button type="button" data-press="" data-tint={kind === 'primary' ? 'blue' : undefined} {...p} disabled={disabled || busy} className={cx(s.btn, kind !== 'default' && s[kind], small && s.sm, className)}>{busy ? <Spinner size={16} /> : icon}{children}</button>
}
/** label 必填：既是悬停提示也是读屏名称 */
export function IconButton({ label, on, small, children, className, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; on?: boolean; small?: boolean }) {
  return <Tip text={label}><button type="button" data-press="" aria-label={label} data-on={on || undefined} {...p} className={cx(s.icon, small && s.sm, className)}>{children}</button></Tip>
}
export const Spinner = ({ size = 22 }: { size?: number }) => <LoaderCircle size={size} className={s.spin} aria-label="加载中" />
export const Dot = ({ n }: { n: number }) => (n > 0 ? <span className={s.dot}>{n > 99 ? '99+' : n}</span> : null)

/** 悬停提示。移到相邻按钮时立即换，不再等 */
let tipAt = 0
export function Tip({ text, side, children }: { text: string; /** 竖排的按钮用 right，免得盖住上下相邻的 */ side?: 'right'; children: React.ReactElement<any> }) {
  const [at, set] = useState<DOMRect | null>(null)
  const t = useRef<number>(0), box = useRef<HTMLSpanElement>(null), done = useRef(false) // 点过就不再提示，直到指针离开
  const show = (b: HTMLElement) => { const open = () => { tipAt = 0; set(rectOf(b)) }; clearTimeout(t.current); if (Date.now() - tipAt < 200) open(); else t.current = window.setTimeout(open, 450) }
  const out = () => { if (at) tipAt = Date.now(); clearTimeout(t.current); set(null) }, hide = () => { done.current = true; tipAt = 0; clearTimeout(t.current); set(null) }
  useEffect(() => () => clearTimeout(t.current), [])
  // 量出实际宽度再摆：对准按钮中线，贴边时才往里收
  useLayoutEffect(() => {
    const e = box.current; if (!at || !e) return
    const W = window.innerWidth / cssZoom(), H = window.innerHeight / cssZoom(), w = e.offsetWidth, h = e.offsetHeight
    const x = side ? at.right + 16 : at.x + at.width / 2 - w / 2, y = side ? at.y + at.height / 2 - h / 2 : at.bottom > H - 60 ? at.top - h - 8 : at.bottom + 8
    e.style.left = Math.max(8, Math.min(W - w - 8, x)) + 'px'; e.style.top = y + 'px'; e.style.visibility = 'visible'
  }, [at, text])
  return <span style={{ display: 'contents' }} onPointerOver={(e) => { const b = (e.target as HTMLElement).closest('button'); if (b && !at && !done.current) show(b) }} onPointerOut={(e) => { if (!(e.relatedTarget as Element | null)?.closest?.('button') || !e.currentTarget.contains(e.relatedTarget as Node)) done.current = false; out() }} onPointerDown={hide}>{children}{at && createPortal(<span ref={box} className={cx('float', s.tip)}>{text}</span>, document.body)}</span>
}

// ---------- 选择 ----------
export interface Option<T extends string | number> { value: T; label: ReactNode; count?: number | string }
function useTrack(value: unknown, options: Option<any>[]) {
  const at = options.findIndex((o) => o.value === value), box = useRef<HTMLDivElement>(null)
  // 标签太多放不下时，把选中的滚进来
  useLayoutEffect(() => { const e = box.current, b = e?.querySelector<HTMLElement>('[aria-selected=true]'); if (!e || !b || e.scrollWidth <= e.clientWidth) return; const l = b.offsetLeft - 48, r = b.offsetLeft + b.offsetWidth + 48; if (l < e.scrollLeft) e.scrollLeft = l; else if (r > e.scrollLeft + e.clientWidth) e.scrollLeft = r - e.clientWidth }, [at])
  return { ref: box }
}
export function Tabs<T extends string | number>({ value, options, onChange, className }: { value: T; options: Option<T>[]; onChange(v: T): void; className?: string }) {
  return <div role="tablist" data-picks="" {...useTrack(value, options)} className={cx(s.track, s.tabs, className)}>{options.map((o) => <button key={o.value} role="tab" aria-selected={o.value === value} className={s.tab} onClick={() => onChange(o.value)}>{o.label}{o.count !== undefined && <small className="num">{typeof o.count === 'number' ? count(o.count) : o.count}</small>}</button>)}{options.some((o) => o.value === value) && <i data-plate="" className={s.bubble} aria-hidden />}</div>
}
export function Segmented<T extends string | number>({ value, options, onChange }: { value: T; options: Option<T>[]; onChange(v: T): void }) {
  return <div role="tablist" data-picks="" {...useTrack(value, options)} className={cx(s.track, s.seg)}>{options.map((o) => <button key={o.value} role="tab" aria-selected={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}{options.some((o) => o.value === value) && <i data-plate="" className={s.bubble} aria-hidden />}</div>
}
export function Select<T extends string | number>({ value, options, onChange, label, small }: { value: T; options: Option<T>[]; onChange(v: T): void; label?: string; /** 28 高，只在没有分段、输入框的小地方用 */ small?: boolean }) {
  return <Button small={small} aria-label={label} onClick={(e) => openMenu(e.currentTarget, options.map((o) => ({ label: o.label, on: o.value === value, onClick: () => onChange(o.value) })))}>{label && <span style={{ color: 'var(--text-3)' }}>{label}</span>}{options.find((o) => o.value === value)?.label}<ChevronDown size={14} /></Button>
}
export { Switch } from './Switch'
export function Slider({ value, min = 0, max = 1, step = 0.01, onChange, label }: { value: number; min?: number; max?: number; step?: number; onChange(v: number): void; label: string }) {
  return <input type="range" aria-label={label} className={s.slider} style={{ '--p': `${((value - min) / (max - min)) * 100}%`, '--f': (value - min) / (max - min) } as CSSProperties} {...{ min, max, step, value }} onChange={(e) => onChange(Number(e.target.value))} />
}
export function SearchInput({ onSearch, live, className, ...p }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> & { /** 回车或（live 时）停止输入 300ms 后触发 */ onSearch(q: string): void; live?: boolean }) {
  const [v, set] = useState(String(p.defaultValue ?? ''))
  const t = useRef<number>(0)
  return <label className={cx(s.input, className)}><Search size={16} /><input {...p} defaultValue={undefined} value={v} onChange={(e) => { const q = e.target.value; set(q); if (live) { clearTimeout(t.current); t.current = window.setTimeout(() => onSearch(q.trim()), 300) } }} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { clearTimeout(t.current); onSearch(v.trim()) } }} />{v && <IconButton small label="清空" onClick={() => { set(''); onSearch('') }}><X size={16} /></IconButton>}</label>
}

// ---------- 图片 ----------
export function Img({ src, w, h, className, style, alt = '', eager }: { src?: string; w?: number; h?: number; className?: string; style?: CSSProperties; alt?: string; eager?: boolean }) {
  const [ok, set] = useState(false)
  return <div className={cx(s.imgbox, className)} style={style}>{src && <img src={img(src, w, h)} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" data-ok={ok || undefined} onLoad={() => set(true)} />}</div>
}
export const Avatar = ({ src, size = 36, mid, name = '' }: { src?: string; size?: number; mid?: number; name?: string }) => {
  const el = <img className={s.avatar} crossOrigin="anonymous" src={img(src || 'https://i0.hdslb.com/bfs/face/member/noface.jpg', size, size)} width={size} height={size} alt={name} loading="lazy" />
  return mid ? <button type="button" aria-label={name + ' 的空间'} style={{ flex: 'none' }} onClick={(e) => { e.stopPropagation(); nav.go('space', { mid }) }}>{el}</button> : el
}

/** 关闭后再留一会儿用来退场，默认 90ms。返回 [要不要渲染, 是否正在离开] */
export function usePresence(open: boolean, ms = 90) {
  const [keep, set] = useState(open)
  useEffect(() => { if (open) return set(true); const t = setTimeout(() => set(false), ms); return () => clearTimeout(t) }, [open])
  return [open || keep, !open && keep] as const
}
/** 贴着按钮弹出的面板：从按钮长出，缩回按钮。配 usePresence(open, POPUP_OUT) 和 data-leave，transform-origin 自己设在按钮那一边 */
export const popup = s.popup, POPUP_OUT = 220

// ---------- 菜单 ----------
export interface MenuItem { label: ReactNode; icon?: ReactNode; onClick?(): void; danger?: boolean; on?: boolean; disabled?: boolean; sep?: boolean }
const useMenu = create<{ at: { n: number; x: number; y: number; right: number; top: number; pop: boolean } | null; items: MenuItem[] }>(() => ({ at: null, items: [] }))
let opened = 0
/** 在按钮下方（传元素）或鼠标处（传事件坐标）打开菜单 */
export function openMenu(anchor: HTMLElement | { x: number; y: number }, items: MenuItem[]) {
  const r = anchor instanceof HTMLElement ? rectOf(anchor) : null, z = cssZoom(), at = anchor as { x: number; y: number }
  useMenu.setState({ at: r ? { n: ++opened, x: r.left, y: r.bottom + 6, right: r.right, top: r.top - 6, pop: true } : { n: ++opened, x: at.x / z, y: at.y / z, right: at.x / z, top: at.y / z, pop: false }, items })
}
function MenuHost() {
  const { at: now, items } = useMenu(), last = useRef(now)
  if (now) last.current = now
  const [show, leave] = usePresence(!!now, POPUP_OUT), at = show ? last.current : null
  const ref = useRef<HTMLDivElement>(null)
  const [pos, set] = useState<CSSProperties>({ visibility: 'hidden' })
  const close = () => useMenu.setState({ at: null })
  useLayoutEffect(() => {
    if (!at || !ref.current) return
    // offset 系列不受 scale 影响，长到一半也量得准；这里关掉过渡反而会吃掉入场
    const { offsetWidth: w, offsetHeight: h } = ref.current, innerWidth = window.innerWidth / cssZoom(), innerHeight = window.innerHeight / cssZoom()
    const left = at.x + w > innerWidth - 8, up = at.y + h > innerHeight - 8
    set({ left: left ? Math.max(8, at.right - w) : at.x, top: up ? Math.max(8, at.top - h) : at.y, transformOrigin: `${Math.round((at.x + at.right) / 2 - (left ? Math.max(8, at.right - w) : at.x))}px ${up ? 'bottom' : 'top'}` })
    ref.current.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
  }, [at])
  useEffect(() => { if (!now) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const b = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')]; const i = b.indexOf(document.activeElement as HTMLElement); b[(i + (e.key === 'ArrowDown' ? 1 : b.length - 1)) % b.length]?.focus() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [now])
  if (!at) return null
  return createPortal(<div style={{ position: 'fixed', inset: 0, zIndex: 899, pointerEvents: leave ? 'none' : undefined }} data-hold onPointerDown={close} onWheel={close} onContextMenu={(e) => { e.preventDefault(); close() }}>
    <div /* 每次打开都是新的：上一个还在退场就又打开时，不接着用旧的 */ key={at.n} ref={ref} inert={leave} role={leave ? undefined : 'menu'} className={cx('float', s.menu, at.pop && s.popup)} data-pop={at.pop || undefined} data-leave={leave || undefined} style={pos} onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()}>
      {items.map((m, i) => m.sep ? <div key={i} className={s.sep} /> : <button key={i} role="menuitem" className={s.item} data-danger={m.danger || undefined} data-on={m.on || undefined} disabled={m.disabled} onClick={() => { close(); m.onClick?.() }}>{m.icon ?? (items.some((x) => x.icon) && <span className={s.noicon} />)}{m.label}{m.on && <Check size={16} className={s.check} />}</button>)}
    </div></div>, document.fullscreenElement ?? document.body)
}

// ---------- 弹窗 ----------
export function Dialog({ open, onClose, title, width = 480, top, children, footer }: { /** 靠上放：内容高度会变时用，免得整个弹窗跳 */ top?: boolean; open: boolean; onClose(): void; title: ReactNode; width?: number; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!open) return; const prev = document.activeElement as HTMLElement; ref.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role="menu"]')) { e.preventDefault(); e.stopPropagation(); onClose() } }; addEventListener('keydown', k); return () => { removeEventListener('keydown', k); prev?.focus?.() } }, [open])
  const [show, leave] = usePresence(open, 120), scrim = useRef<HTMLDivElement>(null)
  useGhost(scrim, show)
  if (!show) return null
  return createPortal(<div ref={scrim} className={s.scrim} data-top={top || undefined} data-leave={leave || undefined} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}><div ref={ref} tabIndex={-1} role={leave ? undefined : 'dialog'} aria-modal className={cx('float', s.dialog)} style={{ width, outline: 0 }}><div className={s.dhead}><span>{title}</span><IconButton label="关闭" onClick={onClose}><X size={20} /></IconButton></div><div className={s.dbody}>{children}</div>{footer && <div className={s.dfoot}>{footer}</div>}</div></div>, document.fullscreenElement ?? document.body)
}
let qid = 0
const useConfirm = create<{ q: { id: number; title: string; body?: ReactNode; ok: string; danger?: boolean; near?: HTMLElement; done(v: boolean): void } | null }>(() => ({ q: null }))
/** near 传触发按钮时，确认框贴着按钮出、没有遮罩（删一条评论这类小事）；不传是居中弹窗（清空、删稿件）。
 *  if (await confirm({ title: '删除这条评论？', ok: '删除', danger: true })) … */
export const confirm = (q: { title: string; body?: ReactNode; ok: string; danger?: boolean; near?: HTMLElement }) => new Promise<boolean>((r) => useConfirm.setState({ q: { ...q, id: ++qid, done: (v) => { useConfirm.setState({ q: null }); r(v) } } }))
function ConfirmHost() {
  const q = useConfirm((x) => x.q), last = useRef(q); if (q?.near) last.current = q
  const [show, leave] = usePresence(!!q?.near, POPUP_OUT), n = show ? last.current : null
  return <>{n && <NearConfirm key={n.id} q={n} near={n.near!} leave={leave} />}{q && !q.near && <Dialog open title={q.title} width={400} onClose={() => q.done(false)} footer={<><Button onClick={() => q.done(false)}>取消</Button><Button kind={q.danger ? 'danger' : 'primary'} onClick={() => q.done(true)}>{q.ok}</Button></>}>{q.body}</Dialog>}</>
}

function NearConfirm({ q, near, leave }: { q: { title: string; body?: ReactNode; ok: string; danger?: boolean; done(v: boolean): void }; near: HTMLElement; leave: boolean }) {
  const ref = useRef<HTMLDivElement>(null), [pos, set] = useState<CSSProperties>({ visibility: 'hidden' })
  useLayoutEffect(() => {
    const r = rectOf(near), innerWidth = window.innerWidth / cssZoom(), innerHeight = window.innerHeight / cssZoom(), h = ref.current!.offsetHeight, up = r.bottom + 6 + h > innerHeight - 8, left = Math.min(innerWidth - 288, Math.max(8, r.right - 280))
    set({ left, top: up ? Math.max(8, r.top - 6 - h) : r.bottom + 6, transformOrigin: `${r.x + r.width / 2 - left}px ${up ? '100%' : '0'}` })
    ref.current!.querySelectorAll('button')[1]?.focus({ preventScroll: true })
  }, [])
  useLayoutEffect(() => {
    if (leave) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); q.done(false) } }
    addEventListener('keydown', k, true); return () => { removeEventListener('keydown', k, true); near.focus?.({ preventScroll: true }) }
  }, [leave])
  return createPortal(<div style={{ position: 'fixed', inset: 0, zIndex: 898, pointerEvents: leave ? 'none' : undefined }} onPointerDown={(e) => e.target === e.currentTarget && q.done(false)} onWheel={() => q.done(false)}><div ref={ref} role={leave ? undefined : 'alertdialog'} aria-label={q.title} inert={leave} data-leave={leave || undefined} className={cx('float', s.near, s.popup)} style={pos}><b>{q.title}</b>{q.body && <div>{q.body}</div>}<footer><Button small onClick={() => q.done(false)}>取消</Button><Button small kind={q.danger ? 'danger' : 'primary'} onClick={() => q.done(true)}>{q.ok}</Button></footer></div></div>, document.fullscreenElement ?? document.body)
}

// ---------- 轻提示 ----------
interface T { id: number; /** 正在离开 */ out?: boolean; text: string; bad?: boolean; action?: { label: string; onClick(): void } }
const useToasts = create<{ list: T[] }>(() => ({ list: [] }))
let tid = 0
const drop = (id: number) => { useToasts.setState((x) => ({ list: x.list.map((t) => (t.id === id ? { ...t, out: true } : t)) })); setTimeout(() => useToasts.setState((x) => ({ list: x.list.filter((t) => t.id !== id) })), 120) }
export function toast(text: string, o: { bad?: boolean; action?: T['action'] } = {}) {
  const id = ++tid; useToasts.getState().list.filter((t) => !t.out).slice(0, -2).forEach((t) => drop(t.id))
  useToasts.setState((x) => ({ list: [...x.list, { id, text, ...o }] })); setTimeout(() => drop(id), o.action ? 6000 : 2600)
}
export const toastError = (e: unknown) => toast(e instanceof Error ? e.message : String(e), { bad: true })
function ToastHost() {
  const l = useToasts((x) => x.list), box = useRef<HTMLDivElement>(null), was = useRef(new Map<Element, number>())
  // 来一条、走一条时，其余几条滑过去让位。整叠是贴着底边排的，位置从底边量起；上一段没滑完就从眼前的位置接着滑
  useLayoutEffect(() => {
    const e = box.current!, next = new Map([...e.children].map((c) => [c, (c as HTMLElement).offsetTop - e.offsetHeight]))
    if (!flatNow()) for (const [c, y] of next) { const d = (was.current.get(c) ?? y) - y; if (d) c.animate([{ translate: `0 ${d + (parseFloat(getComputedStyle(c).translate.split(' ')[1]) || 0)}px` }, { translate: '0 0' }], { duration: 470, easing: getComputedStyle(e).getPropertyValue('--spring-flat') }) }
    was.current = next
  }, [l])
  return createPortal(<div ref={box} className={s.toasts} role="status">{l.map((t) => <div key={t.id} data-leave={t.out || undefined} className={cx('float', s.toast)}>{t.bad && <CircleAlert size={18} />}{t.text}{t.action && <button onClick={() => { drop(t.id); t.action!.onClick() }}>{t.action.label}</button>}</div>)}</div>, document.fullscreenElement ?? document.body)
}
export const Hosts = () => <><MenuHost /><ConfirmHost /><ToastHost /></>

// ---------- 状态 ----------
/** 【《“ 这类开头的标点左半边是空白，标题会显得缩进；往左收半个字，和封面左边对齐（字体不支持 text-spacing-trim） */
export const hang = (t?: string) => (/^[【《〈「『〔（“‘]/.test(t ?? '') ? 'hang' : undefined)
export const Skeleton = ({ w = '100%', h = 14, r, style }: { w?: number | string; h?: number | string; r?: number | string; style?: CSSProperties }) => <div className={s.sk} style={{ width: w, height: h, borderRadius: r, ...style }} />
/** 整页的空状态带静态电视脸；面板、弹窗、列表里的小块空状态写 small（没有脸）。说清为什么空、怎么放进来，最多一个按钮 */
export const Empty = ({ title, children, face = 'empty', small }: { title: string; children?: ReactNode; face?: Face; small?: boolean }) => <div className={s.state} data-small={small || undefined}>{!small && <TvFace face={face} />}<div><h3>{title}</h3>{children}</div></div>
export function ErrorState({ error, onRetry, small }: { error: unknown; onRetry?(): void; small?: boolean }) {
  const api = error instanceof ApiError ? error : null, code = api?.code, msg = error instanceof Error ? error.message : String(error)
  if (api?.needLogin) return <Empty small={small} title="登录后才能看"><Button kind="primary" onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></Empty>
  const off = !navigator.onLine || /network|fetch|timeout|ERR_|超时|断网/i.test(msg), gone = code === -404 || code === 62002 || code === 62004 || code === 62012, busy = code === -412 || code === -352 || code === -509 || code === -799
  const title = off ? '网络没连上' : gone ? '内容已失效，或被 UP 主设为不可见' : busy ? '请求太频繁，B 站暂时不给数据' : '没能加载出来'
  return <Empty small={small} face={off ? 'offline' : 'gone'} title={title}>{off ? <p>检查网络后重新加载。</p> : busy ? <p>过几分钟再试。</p> : !gone && <p>{msg}</p>}{!!code && <small>错误码 {code}</small>}{onRetry && !gone && <Button onClick={onRetry}>重新加载</Button>}</Empty>
}

// ---------- 页面骨架 ----------
const ScrollCtx = createContext<{ current: HTMLDivElement | null }>({ current: null })
/** 最近的滚动容器，给虚拟列表和无限加载用 */
export const useScroller = () => useContext(ScrollCtx)
/** 超过两屏先跳到一屏处再滚，免得沿途加载大量封面 */
const toTop = (e: HTMLElement) => { if (e.scrollTop > e.clientHeight * 2) e.scrollTop = e.clientHeight; e.scrollTo({ top: 0, behavior: 'smooth' }) }
/** 每个页面的最外层。自己滚动；隐藏再显示时恢复滚动位置；点侧栏当前项时回到顶部。width = 内容最大宽度 */
export function Page({ children, width, pad = true, ref, onRefresh, refreshLabel = '刷新', fabs, cta }: { refreshLabel?: string } & { children: ReactNode; /** 默认 1700，和首页第一列对齐 */ width?: number; pad?: boolean; ref?: Ref<HTMLDivElement>; /** 给了就在右下角显示刷新按钮 */ onRefresh?(): void; /** 右下角追加的浮动按钮 */ fabs?: ReactNode; /** 右下角带字的主按钮，粉玻璃，压在内容上。一页最多一个 */ cta?: { label: string; icon: ReactNode; tip?: string; onClick(): void } }) {
  const [far, setFar] = useState(false)
  const el = useRef<HTMLDivElement>(null), top = useRef(0)
  useLayoutEffect(() => {
    const e = el.current!; e.scrollTop = top.current
    const f = () => { top.current = e.scrollTop; setFar(e.scrollTop > 1200) }
    const again = () => toTop(e)
    e.addEventListener('scroll', f, { passive: true }); addEventListener('nav:again', again)
    return () => { e.removeEventListener('scroll', f); removeEventListener('nav:again', again) }
  }, [])
  return <ScrollCtx value={el}><div ref={(n) => { el.current = n; if (typeof ref === 'function') ref(n); else if (ref) ref.current = n }} className={s.page} data-pad={pad ? undefined : '0'}><div className={s.inner} style={{ maxWidth: pad ? (width ?? 1700) : width }}>{children}</div></div><div className={s.corner} data-cta={!!cta || undefined}>{(fabs || onRefresh || far) && <div className={cx('clear', s.fabs)}>{fabs}{onRefresh && <Tip text={refreshLabel}><button type="button" data-press="" aria-label={refreshLabel} onClick={onRefresh}><RefreshCw size={20} /></button></Tip>}{far && <Tip text="回到顶部"><button type="button" data-press="" aria-label="回到顶部" onClick={() => el.current && toTop(el.current)}><ArrowUp size={20} /></button></Tip>}</div>}{cta && <Tip text={cta.tip ?? cta.label}><button type="button" className={cx('dye', s.cta)} onClick={cta.onClick}>{cta.icon}{cta.label}</button></Tip>}</div></ScrollCtx>
}
export const PageHead = ({ title, children }: { title?: ReactNode; children?: ReactNode }) => <div className={s.head}>{title && <h1>{title}</h1>}{children}</div>
export const Grow = () => <div className={s.grow} />

/** 放在列表末尾：快到底部时自动加载下一页 */
export function LoadMore({ more, busy, error, onLoad, endText = '到底了', margin = 1800 }: { /** 离底部还有多少像素就开始加载 */ margin?: number; more: boolean; busy: boolean; error?: unknown; onLoad(): void; endText?: string }) {
  const ref = useRef<HTMLDivElement>(null), root = useScroller(), cb = useRef(onLoad)
  cb.current = onLoad
  useEffect(() => {
    if (!more || busy || error) return
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) cb.current() }, { root: root.current, rootMargin: margin + 'px' })
    io.observe(ref.current!)
    return () => io.disconnect()
  }, [more, busy, error])
  return <div ref={ref} className={s.end}>{error ? <>{error instanceof Error ? error.message : '加载失败'}　<Button small onClick={onLoad}>重试</Button></> : busy ? <Spinner /> : !more ? endText : null}</div>
}

/** 页码。中间最多露 5 页，首尾常在；compact 只有“3 / 25”和左右两个按钮 */
export function Pager({ page, pages, onChange, compact }: { page: number; pages: number; onChange(p: number): void; compact?: boolean }) {
  if (pages < 2) return null
  const from = Math.max(2, Math.min(page - 2, pages - 5)), to = Math.min(pages - 1, Math.max(page + 2, 6))
  const mid = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
  const num = (n: number) => <button key={n} type="button" aria-current={n === page ? 'page' : undefined} onClick={() => n !== page && onChange(n)}>{n}</button>
  return <nav className={s.pager} aria-label="翻页">
    <IconButton label="上一页" disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronLeft size={18} /></IconButton>
    {compact ? <span className="num">{page} / {pages}</span> : <>{num(1)}{from > 2 && <i>…</i>}{mid.map(num)}{to < pages - 1 && <i>…</i>}{num(pages)}</>}
    <IconButton label="下一页" disabled={page >= pages} onClick={() => onChange(page + 1)}><ChevronRight size={18} /></IconButton>
  </nav>
}

// ---------- 视频卡片 ----------
export const addLater = (v: { aid?: number; bvid: string }) => api.post(A + '/x/v2/history/toview/add', v.aid ? { aid: v.aid } : { bvid: v.bvid }).then(() => toast('已加入稍后再看'), toastError)
export const openVideo = (v: VideoItem) => (v.route ? nav.to(v.route) : nav.go('video', { bvid: v.bvid, cid: v.cid }))
/** 稍后再看：卡片上的时钟就地变对勾，再点移除 */
const useLater = create<{ on: Record<string, boolean> }>(() => ({ on: {} }))
async function toggleLater(v: VideoItem) {
  const was = !!useLater.getState().on[v.bvid], set = (x: boolean) => useLater.setState((s) => ({ on: { ...s.on, [v.bvid]: x } }))
  set(!was)
  try { await api.post(A + '/x/v2/history/toview/' + (was ? 'del' : 'add'), { aid: v.aid ?? bv2av(v.bvid) }) } catch (e) { set(was); toastError(e) }
}
// ---- 封面预览：鼠标真的动过、停留 400ms 才请求；滚动时划过不算；全局只有一个 ----
const usePreview = create<{ id: string | null }>(() => ({ id: null }))
let previewTimer = 0, scrolledAt = 0, previewDelay = 400
addEventListener('scroll', () => { scrolledAt = performance.now(); clearTimeout(previewTimer); previewTimer = 0; if (usePreview.getState().id) usePreview.setState({ id: null }) }, { capture: true, passive: true })
const previewMove = (id: string, e: React.PointerEvent) => { if (previewTimer || usePreview.getState().id === id || !(e.movementX || e.movementY) || performance.now() - scrolledAt < 150) return; previewTimer = window.setTimeout(() => usePreview.setState({ id }), previewDelay) }
const previewLeave = () => { clearTimeout(previewTimer); previewTimer = 0; if (usePreview.getState().id) usePreview.setState({ id: null }) }
function HoverPreview({ v }: { v: VideoItem }) {
  const [src, set] = useState(''), [ok, setOk] = useState(false), bar = useRef<HTMLElement>(null), el = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const cid = v.cid ?? (await api.get(A + '/x/player/pagelist', { bvid: v.bvid }))[0].cid
        if (!live) return
        const d = await api.get(A + '/x/player/wbi/playurl', { bvid: v.bvid, cid, qn: 32, fnval: 1, platform: 'html5', high_quality: 1 }, { wbi: true })
        if (live) set(d.durl?.[0]?.url?.replace(/^http:/, 'https:') ?? '')
      } catch (e) { if (e instanceof ApiError && [-412, -352, -509, -799].includes(e.code)) previewDelay = 600 }
    })()
    return () => { live = false }
  }, [])
  useEffect(() => { const e = el.current; return () => { if (e) { e.pause(); e.removeAttribute('src'); e.load() } } }, [src])
  return src ? <div style={{ opacity: ok ? 1 : 0, transition: 'opacity 120ms' }}><video ref={el} data-preview className={s.preview} src={src} muted autoPlay playsInline onLoadedData={() => setOk(true)} onTimeUpdate={(e) => { if (bar.current) bar.current.style.transform = `scaleX(${e.currentTarget.currentTime / (e.currentTarget.duration || 1)})` }} /><div className={s.pbar}><i ref={bar} style={{ transform: 'scaleX(0)' }} /></div></div> : null
}
/** layout=row 是左图右文的横排。menu 追加到右键/更多菜单 */
export function VideoCard({ v, layout = 'grid', menu, coverWidth = 340, thumbWidth, extra }: { v: VideoItem; layout?: 'grid' | 'row'; menu?: MenuItem[]; coverWidth?: number; thumbWidth?: number; extra?: ReactNode }) {
  const items = (): MenuItem[] => [
    ...(v.route ? [] : [{ label: '稍后再看', icon: <Clock size={16} />, onClick: () => addLater(v) }, { label: '复制 BV 号', icon: <Copy size={16} />, onClick: () => window.bili.clipboard.writeText(v.bvid).then(() => toast('已复制 ' + v.bvid)) }]),
    ...(v.author?.mid ? [{ label: `查看 ${v.author.name}`, icon: <UserRound size={16} />, onClick: () => nav.go('space', { mid: v.author!.mid }) }] : []),
    ...(menu?.length ? [{ sep: true, label: '' }, ...menu] : []),
  ]
  const id = useId(), hover = usePreview((x) => x.id === id), still = useStill(), later = useLater((x) => !!x.on[v.bvid]), playing = useNow((x) => !!v.bvid && !v.route && x.now?.bvid === v.bvid), can = layout === 'grid' && !v.route
  const pct = v.progress === -1 ? 100 : v.progress && v.duration ? (v.progress / v.duration) * 100 : 0
  const time = v.progress === -1 ? '已看完' : v.progress ? `${duration(v.progress)} / ${duration(v.duration)}` : v.duration ? duration(v.duration) : '', plays = layout === 'grid' && v.view !== undefined, dms = layout === 'grid' && !!v.danmaku
  return <article data-plate={layout} className={cx(s.card, layout === 'row' && s.row)} style={thumbWidth ? { '--w': thumbWidth + 'px' } as CSSProperties : undefined} tabIndex={0} onClick={() => openVideo(v)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) openVideo(v) }} onContextMenu={(e) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, items()) }}><div className={s.lift} data-lift>
    <div className={s.thumb} onPointerMove={can ? (e) => previewMove(id, e) : undefined} onPointerLeave={can ? previewLeave : undefined}><Img src={v.cover} w={layout === 'row' ? (thumbWidth ?? 168) : coverWidth} h={Math.round((layout === 'row' ? (thumbWidth ?? 168) : coverWidth) * .5625)} className={s.cover} eager />
      {hover && !still && <HoverPreview v={v} />}
      {playing ? <span className={cx(s.badge, s.playing)}>正在播放</span> : v.badge && <span className={s.badge}>{v.badge}</span>}
      {(plays || dms || time) && <div className={s.meta}>{plays && <span><PlayBoxIcon />{count(v.view)}</span>}{dms && <span><DmBoxIcon />{count(v.danmaku)}</span>}{time && <span className={s.time}>{time}</span>}</div>}
      {pct > 0 && <div className={s.bar}><i style={{ width: pct + '%' }} /></div>}
      {!v.route && layout === 'grid' && <div className={s.quick}><Tip text={later ? '移出稍后再看' : '稍后再看'}><button type="button" aria-label="稍后再看" aria-pressed={later} data-on={later || undefined} onClick={(e) => { e.stopPropagation(); void toggleLater(v) }}>{later ? <Check size={16} /> : <Clock size={16} />}</button></Tip></div>}
    </div>
    <div className={s.cbody}><h3 className={cx(s.title, 'clamp2', hang(v.title))} title={v.title}>{v.title}</h3>{layout === 'grid' && <button type="button" aria-label="更多" className={cx(s.icon, s.sm, s.more)} onClick={(e) => { e.stopPropagation(); openMenu(e.currentTarget, items()) }}><EllipsisVertical size={16} /></button>}
      <div className={s.sub}>{v.reason && <span className={s.reason}>{v.reason}</span>}{v.author && layout === 'grid' && !v.reason && <span className={s.up}><UpIcon /></span>}{v.author && <button type="button" className="clamp1" onClick={(e) => { e.stopPropagation(); if (v.author!.mid) nav.go('space', { mid: v.author!.mid }) }}>{v.author.name}</button>}{layout === 'row' && v.view !== undefined ? <span className={s.plays}><span className="num">{count(v.view)}</span>播放</span> : v.when ? <span className="num" style={{ whiteSpace: 'nowrap' }}>{v.when}</span> : !!v.pubdate && <span className="num" style={{ whiteSpace: 'nowrap' }}>{ago(v.pubdate)}</span>}</div>{extra}
    </div>
  </div></article>
}
/** 自适应列数的视频网格。min 是卡片最小宽度 */
export function VideoGrid({ items, menu, min = 272, loading, children }: { items: VideoItem[]; menu?: (v: VideoItem, i: number) => MenuItem[]; min?: number; /** 显示骨架的数量 */ loading?: number; children?: ReactNode }) {
  return <div className={s.grid} style={{ '--min': min + 'px' } as CSSProperties}>{items.map((v, i) => <VideoCard key={v.key ?? v.bvid} v={v} menu={menu?.(v, i)} />)}{!!loading && Array.from({ length: loading }, (_, i) => <div key={'s' + i} className={s.slot}><div><Skeleton h="auto" r="var(--r-in)" style={{ aspectRatio: '16/9' }} /><Skeleton w="92%" style={{ marginTop: 12 }} /><Skeleton w="55%" style={{ marginTop: 8 }} /></div></div>)}{children}</div>
}
/** 把页面的主标签放到顶栏 logo 右边（原版的位置）。每页最多一组，次级筛选放页面里 */
export function HeaderTabs<T extends string>({ value, options, onChange }: { value: T; options: (HeaderTab & { value: T })[]; onChange(v: T): void }) {
  const cb = useRef(onChange); cb.current = onChange
  const key = JSON.stringify(options)
  useLayoutEffect(() => { useHeader.setState({ tabs: { value, options, onChange: (v) => cb.current(v as T) } }) }, [value, key])
  useLayoutEffect(() => () => useHeader.setState({ tabs: null }), [])
  return null
}
