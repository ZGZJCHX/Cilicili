/** 就地展开、收起。布局一步到位，再用动画把“原来的样子”滑过去：露出多少由 clip-path 裁，周围的内容用 translate 让位，全程只重排一次。
 *  外面套着有底色或会裁切的框时，框自己也要跟着长，改成逐帧改高度。临界阻尼弹簧，不回弹；中途反向时接着当前位置和速度走（和 lib/slide.ts 同一条公式）。
 *  变高 response .4、变矮 .32，是自己定的（苹果没公布，见 docs/展开收起.md） */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react'
import { ChevronDown } from 'lucide-react'
import { cssZoom } from '@/lib/settings'
import { flatNow } from './tilt'
import s from './ui.module.css'

type XV = [number, number]
interface Around { near: HTMLElement[]; boxed: boolean; scroller: HTMLElement | null }
interface Run extends Around { size: XV; w: number; a: Animation; mine: Map<Element, Shift>; end(): void }
/** 正在让位的元素。同时开一个、关一个时，后来的从眼前的位置和速度接手：每个元素只有一条动画。不用 composite: 'add'，那会让整条动画退回主线程 */
interface Shift { p: XV; w: number; a: Animation }
const shifts = new WeakMap<Element, Shift>()
const PAD = 24 /* 悬停底板会伸出卡片外 */, live = new WeakMap<HTMLElement, Run>()
const at = ([x, v]: XV, w: number, t: number): XV => { const c = v + w * x, k = Math.exp(-w * t); return [(x + c * t) * k, (c - w * (x + c * t)) * k] }
const now = (r: { a: Animation }) => Number(r.a.currentTime ?? 0) / 1000
const solid = (c: CSSStyleDeclaration) => c.boxShadow !== 'none' || c.backgroundImage !== 'none' || parseFloat(c.borderBottomWidth) > 0 || c.overflowY !== 'visible' || c.contentVisibility === 'auto' || !/, 0\)$|transparent/.test(c.backgroundColor)
/** 到滚动容器为止，每一层的兄弟；路上有没有带底色、会裁切的框 */
function around(el: HTMLElement): Around {
  const near = [el]; let boxed = false
  for (let n = el; ;) {
    const p = n.parentElement; if (!p) return { near, boxed, scroller: null }
    for (const e of p.children) if (e !== n) near.push(e as HTMLElement)
    const c = getComputedStyle(p); if (p === document.body || /auto|scroll/.test(c.overflowY)) return { near, boxed, scroller: p === document.body ? null : p }
    boxed ||= solid(c); n = p
  }
}
interface Opt { /** 摆成最后的样子 */ rest(): void; /** 播的时候内容要完整，不能先裁成最后的样子；h 是最后的高度 */ loose?(h: number): void; /** 变矮后它要是滚出了上边，就把它带回来 */ back?: HTMLElement | null; /** 内容已经换掉时，原来的高度和滚动位置 */ from?: { h: number; top: number }; done?(): void }
function fold(el: HTMLElement, { rest, loose, back, from, done }: Opt) {
  // 减少动态时只是不播，收起后把开头带回来照做
  const old = live.get(el), flat = flatNow()
  const z = cssZoom(), box = (e: Element) => { const r = e.getBoundingClientRect(); return [r.top / z, r.height / z] as const }
  const { near, scroller, ...o } = old ?? around(el), t = old ? now(old) : 0
  // 现在看上去在哪、多高
  const was = near.map(box), top0 = from?.top ?? scroller?.scrollTop ?? 0, room = scroller?.clientHeight
  const h0 = from?.h ?? box(el)[1] + (old && !old.boxed ? at(old.size, old.w, t)[0] : 0), v0 = old ? at(old.size, old.w, t)[1] : 0
  if (old) { old.a.onfinish = null; old.a.cancel(); live.delete(el) }
  // 浏览器自己的滚动锚定会在量完之后再挪一次
  if (scroller) scroller.style.overflowAnchor = 'none'
  rest()
  const h1 = box(el)[1], x = h0 - h1, w = 2 * Math.PI / (x < 0 ? .4 : .32), boxed = o.boxed || !!from || scroller?.clientHeight !== room
  if (back && scroller && x > 0) {
    let d = box(back)[0] - box(scroller)[0] - (parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0)
    for (let e: Element | null = back; e && e !== scroller; e = e.parentElement) { const m = shifts.get(e); if (m) d -= at(m.p, m.w, now(m))[0] }
    if (d < 0) scroller.scrollTop += d
  }
  let a: Animation | undefined; const mine = old?.mine ?? new Map<Element, Shift>()
  const end = () => { a?.cancel(); mine.forEach((m, e) => { if (shifts.get(e) === m) { m.a.cancel(); shifts.delete(e) } }); live.delete(el); rest(); if (scroller) scroller.style.overflowAnchor = ''; done?.() }
  if (flat || Math.abs(x) < .5) return end()
  loose?.(h1)
  const top1 = scroller?.scrollTop ?? 0, moved: [HTMLElement, XV, string][] = []
  if (!boxed) {
    const speed = near.map((e) => { const m = shifts.get(e); if (!m) return 0; const v = at(m.p, m.w, now(m))[1]; m.a.cancel(); shifts.delete(e); return v })
    near.forEach((e, i) => {
      const [y, h] = box(e), m = was[i][0] - y
      // 路上一直在窗口外的不用动
      if (Math.abs(m) > .5 && Math.min(y, y + m) * z < innerHeight && (Math.max(y, y + m) + h) * z > 0) moved.push([e, [m, speed[i]], getComputedStyle(e).translate])
    })
  }
  const size: XV = [x, v0], far = [size, ...moved.map((m) => m[1])]
  let d = .1; while (d < 1.5 && far.some((p) => Math.abs(at(p, w, d)[0]) > .4)) d += 1 / 60
  const n = Math.ceil(d * 60)
  const go = (e: Element, p: XV, key: (x: number) => Keyframe) => e.animate(Array.from({ length: n + 1 }, (_, i) => key(i === n ? 0 : +at(p, w, i * d / n)[0].toFixed(2))), { duration: d * 1000, fill: 'forwards' })
  if (boxed) {
    el.style.maxHeight = 'none'; el.style.overflow = 'clip'
    // 变高的一头跟着 auto 走：播的时候内容才加载出来，也不会在最后跳一下
    a = go(el, size, (x) => ({ height: loose ? `${Math.max(0, h1 + x)}px` : `calc-size(auto, max(0px, size + ${x}px))` }))
  } else {
    el.style.overflow = 'visible'
    a = go(el, size, (x) => ({ clipPath: `inset(${-PAD}px ${-PAD}px ${-x}px)` }))
    for (const [e, p, own] of moved) {
      const [bx = '0px', by = '0px'] = own === 'none' ? [] : own.split(/ (?![^(]*\))/), m = { p, w, a: go(e, p, (x) => ({ translate: `${bx} calc(${by} + ${x}px)` })) }
      shifts.set(e, m); mine.set(e, m)
    }
  }
  const run: Run = { near, scroller, boxed, size, w, a, mine, end }
  live.set(el, run); a.onfinish = end
  if (boxed && scroller) {
    // 刚才量的时候框已经缩过一次，滚动位置可能被顶上去了，先放回原处；要带回开头的，和高度一起走
    scroller.scrollTop = top0
    const by = back ? top0 - top1 : 0
    if (by > 1) { const step = () => { if (live.get(el) !== run) return; scroller.scrollTop = top1 + by * at([1, 0], w, now(run))[0]; requestAnimationFrame(step) }; requestAnimationFrame(step) }
  }
}
/** 内容整个换掉（楼中楼的预览换成一页）时，从原来的高度长到新的。换之前 sizeOf，换好后在布局阶段 resize；back 见 Fold。
 *  中间可能要等网络，等的时候照样能滚，所以滚动位置一直跟着；不用了要 stop */
export interface Size { h: number; top: number; stop(): void }
export function sizeOf(el: HTMLElement): Size {
  let p = el.parentElement; while (p && !/auto|scroll/.test(getComputedStyle(p).overflowY)) p = p.parentElement
  const on = () => { me.top = p!.scrollTop }, me: Size = { h: el.getBoundingClientRect().height / cssZoom(), top: p?.scrollTop ?? 0, stop: () => p?.removeEventListener('scroll', on) }
  p?.addEventListener('scroll', on, { passive: true }); return me
}
export const resize = (el: HTMLElement, from: Size, back?: HTMLElement | null) => { from.stop(); fold(el, { from, back, rest: () => { el.style.maxHeight = el.style.overflow = '' } }) }

interface FoldProps {
  open: boolean; /** 收起时还露多高，默认 0（收起后内容卸载） */ peek?: string; /** 文字：收起时露几行，末尾带省略号 */ lines?: number
  /** 收起后如果它滚出了上边，就把它带回来。文字默认是自己的开头 */ back?: RefObject<HTMLElement | null>
  /** lines 时：收起状态下放不放得下，决定要不要给“展开” */ onOver?(over: boolean): void
  ref?: Ref<HTMLDivElement>; id?: string; className?: string
  /** 写成函数能知道“现在是不是全露着”，收起动画播完才变 false */ children?: ReactNode | ((full: boolean) => ReactNode)
}
export function Fold({ open, peek = '0px', lines, back, onOver, ref, id, className, children }: FoldProps) {
  const el = useRef<HTMLDivElement>(null), shown = useRef<boolean>(undefined), none = !lines && peek === '0px', [keep, setKeep] = useState(open)
  if (open && !keep) setKeep(true)
  const full = open || keep
  // 收起时外面往往已经不给内容了（回复框的对象清空），动画里接着用最后那份
  const last = useRef(children); if (open || !none) last.current = children
  useLayoutEffect(() => {
    const e = el.current!, c = e.style, loose = (h: number) => { c.display = 'flow-root'; c.webkitLineClamp = ''; c.maxHeight = h + 'px' }
    const rest = () => {
      // flow-root：里面的外边距算进自己的高度，不然开头和结尾会差出一截
      if (!open && lines) { c.display = '-webkit-box'; c.webkitBoxOrient = 'vertical'; c.webkitLineClamp = String(lines); c.overflow = 'hidden'; c.maxHeight = '' }
      else { c.display = 'flow-root'; c.webkitLineClamp = ''; c.overflow = open ? '' : none ? 'clip' : /* 露着一行的，焦点走到后面时要能滚出来 */ 'hidden'; c.maxHeight = open ? '' : peek }
    }
    // 刚挂上，或从后台回来：直接摆好
    const was = shown.current; shown.current = open
    if (was === undefined || was === open) return rest()
    fold(e, { rest, loose: open ? undefined : loose, back: open ? null : back ? back.current : lines ? e : null, done: () => {
      if (!open) return setKeep(false)
      // 列表最底下的回复框：长完了再滚进来
      if (e.querySelector('[data-autofocus]') === document.activeElement) e.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    } })
    // 还没收完又打开：里面没有重新挂载，焦点要自己给
    if (open) e.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true })
  }, [open, peek, lines])
  // 卸载或藏进后台：立刻收尾，别让周围的内容停在半路
  useLayoutEffect(() => { const e = el.current!; return () => live.get(e)?.end() }, [])
  const check = useRef(() => {}); check.current = () => { const e = el.current; if (e && onOver && !open && e.clientHeight && !live.has(e)) onOver(e.scrollHeight > e.clientHeight + 2) }
  useEffect(() => check.current())
  useEffect(() => { if (!onOver) return; const ro = new ResizeObserver(() => check.current()); ro.observe(el.current!); return () => ro.disconnect() }, [!onOver])
  const set = useCallback((n: HTMLDivElement | null) => { el.current = n; if (typeof ref === 'function') ref(n); else if (ref) ref.current = n }, [])
  const kids = last.current
  return <div ref={set} id={id} className={className} inert={none && !open}>{typeof kids === 'function' ? kids(full) : (full || !none) && kids}</div>
}
/** 展开用的箭头：同一个图标转过去。放在带 aria-expanded 的按钮里 */
export const Chev = ({ size = 16 }: { size?: number }) => <ChevronDown size={size} className={s.chev} />
