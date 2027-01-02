/** 视频上的玻璃。不用 backdrop-filter：只要有一块和视频相交，Chromium 就把整段视频退出硬件叠加层，每帧多画一遍整幅画面，HDR 还会跳亮度（docs/播放页研究.md 第三节）。
 *  改成把背后那一小块画面画进小画布，再套和主窗口同一套镜片滤镜。画布在视频上面只是普通内容，叠加层不受影响；暂停时不跑。 */
import { useEffect, useRef } from 'react'
import { cssZoom } from '@/lib/settings'
import { lens, type Lens, keep } from './glass'

/** 画布只用半分辨率（反正要糊），每秒最多画约 33 次 */
const DENSITY = .5, GAP = 30
interface Pane { c: HTMLCanvasElement; g: CanvasRenderingContext2D; v: HTMLVideoElement }
const panes = new Set<Pane>(), ticking = new WeakMap<HTMLVideoElement, number>()
let last = 0
function paint(list: Iterable<Pane>) {
  // 先量完再画，免得来回触发排版
  const jobs = [...list].map((p) => ({ ...p, r: p.c.getBoundingClientRect(), b: p.v.getBoundingClientRect(), fit: getComputedStyle(p.v).objectFit }))
  for (const { c, g, v, r, b, fit } of jobs) {
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height)
    if (!v.videoWidth || !r.width || !b.width) continue
    const kx = b.width / v.videoWidth, ky = b.height / v.videoHeight, sx = fit === 'fill' ? kx : fit === 'cover' ? Math.max(kx, ky) : Math.min(kx, ky), sy = fit === 'fill' ? ky : sx
    const x = b.x + (b.width - v.videoWidth * sx) / 2, y = b.y + (b.height - v.videoHeight * sy) / 2
    g.drawImage(v, (r.x - x) / sx, (r.y - y) / sy, r.width / sx, r.height / sy, 0, 0, c.width, c.height)
  }
}
function run(v: HTMLVideoElement) {
  if (ticking.has(v)) return
  const next = () => ticking.set(v, v.requestVideoFrameCallback((now) => {
    ticking.delete(v); const mine = [...panes].filter((p) => p.v === v); if (!mine.length) return
    if (now - last >= GAP || mine.length !== panes.size) { last = now; paint(mine) }
    next()
  }))
  next()
}
/** c 铺满它的父元素；父元素是玻璃外壳。返回收起时调用的函数 */
function attach(c: HTMLCanvasElement, v: HTMLVideoElement, soft: number, lift: number) {
  const box = c.parentElement!, g = c.getContext('2d', { alpha: false })!, p: Pane = { c, g, v }; let x: Lens | undefined
  g.imageSmoothingQuality = 'medium'
  const fit = () => {
    const w = box.offsetWidth, h = box.offsetHeight; if (w < 8 || h < 8) return
    const r = Math.max(2, Math.floor(Math.min(parseFloat(getComputedStyle(box).borderTopLeftRadius) || 0, w / 2, h / 2)))
    c.width = Math.ceil(w * devicePixelRatio * DENSITY); c.height = Math.ceil(h * devicePixelRatio * DENSITY)
    const was = x; x = lens(w, h, r, soft, lift, '', was); if (was && was !== x) keep(was)
    const now = x; void now.t.wait.then(() => { if (x === now) { c.style.setProperty('--lens', `url(#${now.id})`); box.dataset.live = '' } })
    c.style.clipPath = `inset(0 round ${r}px)`; paint([p])
  }
  const ro = new ResizeObserver(fit), again = () => paint([p]); ro.observe(box); ro.observe(v)
  panes.add(p); run(v)
  // 暂停着没有新帧：玻璃自己在挪（控制条升起、提示让位）或画面换了铺法时，要主动重画
  let until = 0
  const slide = (e: TransitionEvent) => { if (!v.paused || !/^(bottom|transform|translate|scale)$/.test(e.propertyName) || !(e.target as Element).contains?.(box)) return; const idle = until < performance.now(); until = performance.now() + 400; if (idle) step() }
  const step = () => { if (!panes.has(p)) return; again(); if (performance.now() < until) requestAnimationFrame(step) }
  document.addEventListener('transitionrun', slide); const mo = new MutationObserver(again); if (v.parentElement) mo.observe(v.parentElement, { attributeFilter: ['data-fit'] })
  // 出场动画走完再画一次：暂停着的时候没有新帧来纠正位置
  const t = setTimeout(again, 320); v.addEventListener('loadeddata', again)
  return () => { clearTimeout(t); ro.disconnect(); mo.disconnect(); document.removeEventListener('transitionrun', slide); v.removeEventListener('loadeddata', again); panes.delete(p); keep(x); x = undefined; delete box.dataset.live }
}
const plain = () => matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)').matches
/** 放在玻璃外壳里的第一个元素。外壳用全局 class vglass；on 为假时卸掉，不做任何工作；flat 是 HDR 画面，画进画布颜色对不上，用平的 */
export function Pane({ on = true, flat, menu }: { on?: boolean; flat?: boolean; menu?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), late = useRef<() => void>(undefined)
  useEffect(() => {
    const c = ref.current!, v = c.closest('[data-area]')?.querySelector('video') ?? document.querySelector('video')
    if (!on || flat || !v || plain()) return
    // 上一次的还没到点卸：先卸完，不然它会把新接上的关掉
    late.current?.()
    const off = attach(c, v, menu ? 10 : 2.5, 2.3)
    // 淡出的时候还留着，淡完再卸
    return () => { if (!c.isConnected) return off(); const end = () => { clearTimeout(t); late.current = undefined; off() }, t = setTimeout(end, 240); late.current = end }
  }, [on, flat, menu])
  return <canvas ref={ref} aria-hidden data-menu={menu || undefined} />
}
// 右键菜单、直播清晰度菜单是公用组件：整个落在画面里的自动换成玻璃，压着旁边面板的保持实底
new MutationObserver((list) => {
  for (const m of list) for (const n of m.addedNodes) {
    const e = n instanceof HTMLElement ? n.matches('[role=menu].float') ? n : n.querySelector<HTMLElement>('[role=menu].float') : null; if (!e || plain() || e.scrollHeight > e.clientHeight + 1) continue
    const z = cssZoom(), r = { x: e.offsetLeft * z, y: e.offsetTop * z, w: e.offsetWidth * z, h: e.offsetHeight * z }, v = [...document.querySelectorAll('video')].find((v) => { const b = v.getBoundingClientRect(); return v.videoWidth && v.checkVisibility({ visibilityProperty: true }) && r.x >= b.x && r.y >= b.y && r.x + r.w <= b.right && r.y + r.h <= b.bottom && !v.closest('[data-hdr]') }); if (!v) continue
    const c = document.createElement('canvas'); c.ariaHidden = 'true'; c.dataset.menu = ''; e.classList.add('vglass'); e.prepend(c)
    const off = attach(c, v, 10, 2.3), gone = new MutationObserver(() => { if (!e.isConnected) { off(); gone.disconnect() } }); gone.observe(document.body, { childList: true, subtree: true })
  }
}).observe(document.documentElement, { childList: true, subtree: true })
