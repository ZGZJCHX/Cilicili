/** 液态玻璃的边缘折射。带全局 class `clear`、`float` 的元素自动就有，页面不用写任何代码。
 *  一块玻璃分两部分：靠边一圈像凸棱，把背后的画面往里折、只轻轻糊一下；中间是均匀的磨砂，糊多少由 --soft 定，字压在上面读得清。
 *  只在出现和尺寸变化时算；元素和背后都不动时没有任何重绘。--lens 没好之前 base.css 先用普通模糊顶着。
 *  剖面和斯涅尔公式的思路来自 kube.io/blog/liquid-glass-css-svg，位移图做法参考 github.com/archisvaze/liquid-glass，没有搬代码。 */
import { IS_PLAYER } from '@/lib/nav'
import { flatNow } from './tilt'

const NS = 'http://www.w3.org/2000/svg'
interface Tile { href: string[]; ready: boolean; wait: Promise<void> }
interface Lens { id: string; f: SVGElement; t: Tile; key: string; size(w: number, h: number): void }
/** 凸棱剖面 y=(1-(1-t)^4)^¼，竖直光线按折射率 1.5 折过之后的横向偏移，归一到 0–1 */
const PROFILE = (() => {
  const a = Array.from({ length: 257 }, (_, i) => { const u = 1 - Math.max(i / 256, .023), q = 1 - u ** 4, th = Math.atan(u ** 3 / q ** .75 * 1.18); return Math.tan(th - Math.asin(Math.sin(th) / 1.5)) * (q ** .25 * 26 + 10) })
  const m = Math.max(...a); return a.map((v) => v / m)
})()
const make = (t: string, a: Record<string, string | number>) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, String(a[k])); return e }
let defs: SVGElement | undefined, seq = 0
const tiles = new Map<string, Tile>(), spare: Lens[] = []

const PARTS = [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2]] as const
/** 四角和四条边的小贴图，任何宽高都由它们拼出来（要求 bezel ≤ r）。红绿是位移，蓝是“这里有多靠边”。
 *  拆小是为了滚动流畅：滤镜里的图每帧都要传给显卡，整张大面板那么大的图会让每帧多 5ms */
function tile(r: number, bezel: number, fade: number) {
  const key = [r, bezel, fade].join(), hit = tiles.get(key); if (hit) return hit
  const s = 2 * r + 2, c = document.createElement('canvas'); c.width = c.height = s
  const g = c.getContext('2d')!, im = g.createImageData(s, s)
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const px = x + .5 - s / 2, py = y + .5 - s / 2, qx = Math.abs(px) - 1, qy = Math.abs(py) - 1, l = Math.hypot(Math.max(0, qx), Math.max(0, qy)) || 1
    const deep = Math.max(0, r - (qx > 0 && qy > 0 ? l : Math.max(qx, qy))), t = Math.min(1, deep / bezel), b = Math.min(1, deep / fade), v = PROFILE[Math.round(t * 256)] * 127, i = (y * s + x) * 4
    im.data[i] = 128 - Math.max(0, qx) / l * Math.sign(px) * v; im.data[i + 1] = 128 - Math.max(0, qy) / l * Math.sign(py) * v
    im.data[i + 2] = 255 * (1 - b * b * (3 - 2 * b)); im.data[i + 3] = 255
  }
  g.putImageData(im, 0, 0)
  const href = PARTS.map(([x, y]) => { const w = x === 1 ? 2 : r, h = y === 1 ? 2 : r, p = document.createElement('canvas'); p.width = w; p.height = h; p.getContext('2d')!.drawImage(c, [0, r, r + 2][x], [0, r, r + 2][y], w, h, 0, 0, w, h); return p.toDataURL() })
  // 贴图没解码就挂上去，Chromium 会把整条 backdrop-filter 当作无效，之后也不重算
  const made: Tile = { href, ready: false, wait: Promise.all(href.map((u) => { const im = new Image(); im.src = u; return im.decode().catch(() => {}) })).then(() => new Promise<void>((ok) => requestAnimationFrame(() => { made.ready = true; ok() }))) }
  tiles.set(key, made); return made
}
/** 一块玻璃一份滤镜：改大小只挪里面八张小图，不重新解码、不换 id，所以拖窗口、增减行时折射一直在 */
function lens(w: number, h: number, r: number, soft: number, lift: number, old?: Lens): Lens {
  // 越大的玻璃越厚，弯得越多，到 16 / 38 封顶：再宽就会压到面板里的字。棱宽不超过圆角，否则四角会折出硬线
  const side = Math.min(w, h), thick = soft > 8, bezel = Math.max(2, Math.min(r, Math.round(6 + side * .2), 16)), bend = Math.round(Math.min(38, 16 + side * .4)), fade = thick ? Math.min(r, bezel * 1.5) : bezel
  const key = [r, bezel, fade, bend, soft, lift].join()
  if (old?.key === key) { old.size(w, h); return old }
  const at = spare.findIndex((x) => x.key === key); if (at >= 0) { const x = spare.splice(at, 1)[0]; x.size(w, h); return x }
  const t = tile(r, bezel, fade)
  if (!defs) { defs = make('svg', { 'aria-hidden': 'true', style: 'position:absolute;width:0;height:0;overflow:hidden' }); document.body.append(defs) }
  // 滤镜区域正好等于元素，尺寸变了要在同一帧里跟着改（见 ro），否则多出来的部分会整块缺掉
  const id = 'lens' + ++seq, f = make('filter', { id, x: 0, y: 0, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })
  // 模糊会把区域外的透明卷进来，最后把 alpha 补回 1；k 让棱上聚的光比中间亮一点
  const full = (k: number) => `${k} 0 0 0 0 0 ${k} 0 0 0 0 0 ${k} 0 0 0 0 0 0 1`
  // 棱的提亮：本色只加到 1.1，其余按明暗加白。整条乘上去会把蓝冲成青
  const glow = (k: number) => [0, 1, 2].map((i) => [.21, .72, .07].map((v, j) => +(v * (k - 1.1) + (i === j ? 1.1 : 0)).toFixed(3)).join(' ') + ' 0 0').join(' ') + ' 0 0 0 0 1'
  // 按“多靠边”（蓝通道）把一层盖到下面那层上：a、b 是透明度的斜率和起点
  const over = (top: string, a: number, b: number, base: string, result: string) => [
    make('feColorMatrix', { in: 'm', type: 'matrix', values: `0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${a} 0 ${b}`, result: 'k' }), make('feComposite', { in: top, in2: 'k', operator: 'in', result: 'e' }), make('feMerge', { result }),
  ].map((e, i) => { if (i === 2) e.append(make('feMergeNode', { in: base }), make('feMergeNode', { in: 'e' })); return e })
  const imgs = t.href.map((href, i) => make('feImage', { href, preserveAspectRatio: 'none', result: 'p' + i })), merge = make('feMerge', { result: 'm' })
  merge.append(make('feMergeNode', { in: 'n' }), ...imgs.map((_, i) => make('feMergeNode', { in: 'p' + i })))
  f.append(
    make('feFlood', { 'flood-color': 'rgb(128,128,0)', result: 'n' }), ...imgs, merge,
    make('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: soft }), make('feColorMatrix', { type: 'matrix', values: full(1), result: 'mid' }),
    make('feDisplacementMap', { in: 'SourceGraphic', in2: 'm', scale: bend * 2, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' }), make('feGaussianBlur', { stdDeviation: thick ? 2.5 : 1.2 }), make('feColorMatrix', { type: 'matrix', values: thick ? glow(lift) : full(1.3), result: 'rim' }),
    // 大玻璃从边上的清楚到中间的磨砂多垫一层半糊的，否则像框里套框
    ...(thick ? [make('feGaussianBlur', { in: 'bent', stdDeviation: 8 }), make('feColorMatrix', { type: 'matrix', values: glow((1.1 + lift) / 2), result: 'half' }), ...over('half', 2, 0, 'mid', 'soft'), ...over('rim', 2, -1, 'soft', 'out')] : over('rim', 1, 0, 'mid', 'out')),
  )
  const put = (e: SVGElement, a: Record<string, number>) => { for (const k in a) if (e.getAttribute(k) !== String(a[k])) e.setAttribute(k, String(a[k])) }
  const made: Lens = { id, f, t, key, size(w, h) {
    const X = [0, r, w - r], Y = [0, r, h - r], W = [r, w - 2 * r, r], H = [r, h - 2 * r, r]
    put(f, { width: w, height: h })
    // 正好是胶囊时中间那段宽或高为 0：feImage 的 0 会被当成“整块”，挪到外面去
    PARTS.forEach(([x, y], i) => put(imgs[i], W[x] > 0 && H[y] > 0 ? { x: X[x], y: Y[y], width: W[x], height: H[y] } : { x: -9, y: -9, width: 1, height: 1 }))
  } }
  made.size(w, h); defs.append(f); return made
}
/** 不用了的滤镜留几份给下一个菜单、提示用，多了就删 */
const keep = (x?: Lens) => { if (x) { spare.push(x); if (spare.length > 12) spare.shift()!.f.remove() } }

// ---- 自动挂到页面上的每块玻璃 ----
const GLASS = '.clear, .float', worn = new Map<HTMLElement, { lens?: Lens }>()
function fit(e: HTMLElement) {
  const at = worn.get(e), w = Math.round(e.offsetWidth), h = Math.round(e.offsetHeight)
  if (!at) return
  if (!e.isConnected) { ro.unobserve(e); worn.delete(e); e.style.removeProperty('--lens'); keep(at.lens); return }
  if (w < 8 || h < 8) return
  const st = getComputedStyle(e), num = (k: string, d: number) => parseFloat(st.getPropertyValue(k)) || d, r = Math.max(2, Math.floor(Math.min(parseFloat(st.borderTopLeftRadius) || 0, w / 2, h / 2)))
  const was = at.lens, x = at.lens = lens(w, h, r, num('--soft', 3), num('--lift', 1.5), was), use = () => { if (at.lens === x && e.isConnected) e.style.setProperty('--lens', `url(#${x.id})`) }
  if (x === was && x.t.ready) return
  if (was && was !== x) keep(was)
  // 贴图没好之前先用普通模糊
  if (x.t.ready) use(); else { e.style.removeProperty('--lens'); void x.t.wait.then(use) }
}
// 回调在这一帧画出来之前跑，当场改好就不会露出缺块；拖窗口时也是每帧最多一次
const ro = new ResizeObserver((list) => { for (const { target } of list) fit(target as HTMLElement) })
const wear = (e: HTMLElement) => { if (!worn.has(e)) { worn.set(e, {}); ro.observe(e) } }
// 播放窗口的浮层会盖在视频上：不做实时模糊，base.css 换成实底，只留边缘光影
if (IS_PLAYER) document.documentElement.dataset.video = ''
else {
  document.querySelectorAll<HTMLElement>(GLASS).forEach(wear)
  new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n instanceof HTMLElement) { if (n.matches(GLASS)) wear(n); n.querySelectorAll<HTMLElement>(GLASS).forEach(wear) } }).observe(document.body, { childList: true, subtree: true })
  // 深浅两套棱的亮度不同（--lift）
  new MutationObserver(() => { for (const e of [...worn.keys()]) fit(e) }).observe(document.documentElement, { attributeFilter: ['data-theme'] })
}

// 焦点是键盘带进来的还是鼠标点的：输入框被点击也算 :focus-visible，只能自己记（搜索框用）
addEventListener('keydown', (e) => { if (e.key === 'Tab' || (e.ctrlKey && e.key.toLowerCase() === 'k')) document.documentElement.dataset.kbd = '' }, true)
addEventListener('pointerdown', () => { delete document.documentElement.dataset.kbd }, { capture: true, passive: true })

// ---- 手感：按下从触点亮起，选中块滑动时轻轻提起。都是一次性的，播完不留东西 ----
document.addEventListener('pointerdown', (ev) => {
  const e = (ev.target as Element).closest?.<HTMLElement>('[data-press], .clear button, .clear, nav.glass button')
  if (!e || ev.button || flatNow() || (e as HTMLButtonElement).disabled || getComputedStyle(e).position === 'static') return
  const b = e.getBoundingClientRect(), i = document.createElement('i'), k = e.offsetWidth / b.width || 1
  i.className = 'lit'; i.ariaHidden = 'true'; i.style.cssText = `--x:${(ev.clientX - b.x) * k}px;--y:${(ev.clientY - b.y) * k}px;--d:${Math.min(96, Math.min(e.offsetWidth, e.offsetHeight) * .75)}px`
  e.append(i)
  const on = i.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, fill: 'both' })
  const off = () => { removeEventListener('pointerup', off); removeEventListener('pointercancel', off); void on.finished.then(() => i.dataset.out ? undefined : i.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'both' }).finished).finally(() => i.dataset.out || i.remove()) }
  addEventListener('pointerup', off); addEventListener('pointercancel', off)
}, { passive: true })
document.addEventListener('transitionrun', (ev) => {
  const e = ev.target as HTMLElement
  if (!e.dataset?.glide || ev.pseudoElement || !/^(left|top)$/.test(ev.propertyName) || flatNow()) return
  // 侧栏的选中块滑过来时，按下的光先让开，免得两个方块错着叠在一起
  document.querySelectorAll<HTMLElement>('nav.glass .lit:not([data-out])').forEach((i) => { const o = getComputedStyle(i).opacity; i.dataset.out = '1'; void i.animate({ opacity: [o, 0] }, { duration: 80, fill: 'both' }).finished.finally(() => i.remove()) })
  e.animate([{ scale: 1 }, { scale: 1.06, offset: .3 }, { scale: 1 }], { duration: 420, easing: 'ease-in-out' })
})
