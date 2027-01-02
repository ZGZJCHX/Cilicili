/** 液态玻璃的边缘折射。带全局 class `clear`、`float` 的元素自动就有，页面不用写任何代码。
 *  一块玻璃分两部分：靠边 6–20px 是折射带，取的是玻璃里面的画面，所以贴边那圈是翻过来的、压扁的倒影；中间是均匀的磨砂，糊多少由 --soft 定，字压在上面读得清。
 *  带宽、往里取多远、怎么衰减，都是照 iOS 26 录屏拿“有玻璃”和“没玻璃”的同一块画面对出来的（2027-01-02）。没有彩边。亮边和暗边在 tokens.css 的 --rim、--rim-pink。
 *  只在出现和尺寸变化时算；元素和背后都不动时没有任何重绘。--lens 没好之前 base.css 先用普通模糊顶着。
 *  位移图做法参考 kube.io/blog/liquid-glass-css-svg 和 github.com/archisvaze/liquid-glass，没有搬代码。 */
import { IS_PLAYER } from '@/lib/nav'
import { bake, canBake, snap, warm, type Shot, type Strip } from './bake'
import { HZ, path } from './drift'
import { flatNow } from './tilt'

const NS = 'http://www.w3.org/2000/svg'
interface Tile { href: string[]; ready: boolean; wait: Promise<void> }
interface Lens { id: string; f: SVGElement; t: Tile; key: string; size(w: number, h: number): void }
const make = (t: string, a: Record<string, string | number>) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, String(a[k])); return e }
let defs: SVGElement | undefined, seq = 0
const tiles = new Map<string, Tile>(), spare: Lens[] = []

const PARTS = [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2]] as const
/** 四角和四条边的小贴图，任何宽高都由它们拼出来（要求 bezel ≤ r）。红绿是位移，蓝是“这里有多靠边”。
 *  拆小是为了滚动流畅：滤镜里的图每帧都要传给显卡，整张大面板那么大的图会让每帧多 5ms */
function tile(r: number, bezel: number, fade: number, /** 位移从边上到里面怎么衰减：0 是系统的球面曲线 1−√(1−(1−t)²)，其余按 (1−t)^pow */ pow: number) {
  const key = [r, bezel, fade, pow].join(), hit = tiles.get(key); if (hit) return hit
  const s = 2 * r + 2, c = document.createElement('canvas'); c.width = c.height = s
  const g = c.getContext('2d')!, im = g.createImageData(s, s)
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const px = x + .5 - s / 2, py = y + .5 - s / 2, qx = Math.abs(px) - 1, qy = Math.abs(py) - 1, l = Math.hypot(Math.max(0, qx), Math.max(0, qy)) || 1
    const deep = Math.max(0, r - (qx > 0 && qy > 0 ? l : Math.max(qx, qy))), t = Math.min(1, deep / bezel), b = Math.min(1, deep / fade), v = (pow ? (1 - t) ** pow : 1 - Math.sqrt(1 - (1 - t) ** 2)) * 127, i = (y * s + x) * 4
    im.data[i] = 128 - Math.max(0, qx) / l * Math.sign(px) * v; im.data[i + 1] = 128 - Math.max(0, qy) / l * Math.sign(py) * v
    im.data[i + 2] = 255 * (1 - b * b * (3 - 2 * b)); im.data[i + 3] = 255
  }
  g.putImageData(im, 0, 0)
  const href = PARTS.map(([x, y]) => { const w = x === 1 ? 2 : r, h = y === 1 ? 2 : r, p = document.createElement('canvas'); p.width = w; p.height = h; p.getContext('2d')!.drawImage(c, [0, r, r + 2][x], [0, r, r + 2][y], w, h, 0, 0, w, h); return p.toDataURL() })
  // 贴图没解码就挂上去，Chromium 会把整条 backdrop-filter 当作无效，之后也不重算
  const made: Tile = { href, ready: false, wait: Promise.all(href.map((u) => { const im = new Image(); im.src = u; return im.decode().catch(() => {}) })).then(() => new Promise<void>((ok) => requestAnimationFrame(() => { made.ready = true; ok() }))) }
  tiles.set(key, made); return made
}
const defsNode = () => { if (!defs) { defs = make('svg', { 'aria-hidden': 'true', style: 'position:absolute;width:0;height:0;overflow:hidden' }); document.body.append(defs) } return defs }
const put = (e: SVGElement, a: Record<string, number>) => { for (const k in a) if (e.getAttribute(k) !== String(a[k])) e.setAttribute(k, String(a[k])) }
/** 有色玻璃的颜色照 iOS 锁屏时钟量的：红 ×0.772+82.6，绿 ×0.98，蓝 ×0.888+30。
 *  原生只在中等明暗的壁纸上量过；页面可能全黑或全白，所以把背后收进量过的范围（TAME）。
 *  边上那圈不另配一条曲线，只加“折过来的画面和正下方差多少”：背后有东西边才有明暗，背后是纯黑纯白就没有差，也就不会凭空多出一圈固定的黑边或白边（用户 2027-01-02） */
/** 红绿蓝各自的斜率和起点，并进下面的调色表里一步算完：多一步滤镜，滚动时显卡占用就多几个百分点 */
const DYE = [[.772, .324], [.98, .002], [.888, .118]]
/** 粉玻璃的取样范围每边比自己大一圈（base.css 的 .dye::before 同一个数）：原生的边上映着玻璃外面的东西，只取里面会发闷 */
const OUT = 24
const TAME = ['.45 .455 .47 .52 .65 .675 .68', '.35 .355 .38 .5 .565 .57 .575', '.41 .415 .43 .51 .62 .63 .635']
/** 边上的差值放大多少。两步算完：先各取一半，免得中途超出 1 被截掉 */
const EDGE = .8
/** 空滤镜加上拼好的位移图（结果叫 m）。size 只挪八张小图 */
function frame(t: Tile, r: number, /** 滤镜比玻璃每边多出多少 */ out: number) {
  // 滤镜区域正好等于元素，尺寸变了要在同一帧里跟着改（见 ro），否则多出来的部分会整块缺掉
  const id = 'lens' + ++seq, f = make('filter', { id, x: 0, y: 0, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })
  const imgs = t.href.map((href, i) => make('feImage', { href, preserveAspectRatio: 'none', result: 'p' + i })), merge = make('feMerge', { result: 'm' })
  merge.append(make('feMergeNode', { in: 'n' }), ...imgs.map((_, i) => make('feMergeNode', { in: 'p' + i })))
  f.append(make('feFlood', { 'flood-color': 'rgb(128,128,0)', result: 'n' }), ...imgs, merge)
  return { id, f, size(w: number, h: number) {
    const X = [0, r, w - r], Y = [0, r, h - r], W = [r, w - 2 * r, r], H = [r, h - 2 * r, r]
    put(f, { width: w + 2 * out, height: h + 2 * out })
    // 正好是胶囊时中间那段宽或高为 0：feImage 的 0 会被当成“整块”，挪到外面去
    PARTS.forEach(([x, y], i) => put(imgs[i], W[x] > 0 && H[y] > 0 ? { x: X[x] + out, y: Y[y] + out, width: W[x], height: H[y] } : { x: -9, y: -9, width: 1, height: 1 }))
  } }
}
/** 一块玻璃一份滤镜：改大小只挪里面八张小图，不重新解码、不换 id，所以拖窗口、增减行时折射一直在 */
function lens(w: number, h: number, r: number, soft: number, lift: number, dye: boolean, old?: Lens): Lens {
  // 带宽和往里取多远是系统的数：清玻璃 36% 短边、最多 20，取 1 倍短边、最多 60；常规的 25% 和 0.8 倍。粉的最窄最陡。棱宽不超过圆角，否则四角会折出硬线
  const side = Math.min(w, h), thick = soft > 8, pow = dye ? 2 : 0
  const bezel = Math.max(2, Math.round(Math.min(r, dye ? Math.min(6, side * .22) : Math.min(20, side * (thick ? .25 : .36))))), bend = Math.round(dye ? Math.min(47, side + OUT - 4) : Math.min(60, side * (thick ? .8 : 1))), fade = thick ? Math.min(r, bezel * 1.5) : bezel
  const key = [r, bezel, fade, bend, soft, lift, dye].join()
  if (old?.key === key) { old.size(w, h); return old }
  const at = spare.findIndex((x) => x.key === key); if (at >= 0) { const x = spare.splice(at, 1)[0]; x.size(w, h); return x }
  const t = tile(r, bezel, fade, pow)
  const { id, f, size } = frame(t, r, dye ? OUT : 0)
  // 模糊会把区域外的透明卷进来，最后把 alpha 补回 1
  const solid = '1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1', bent = (from: string) => make('feDisplacementMap', { in: from, in2: 'm', scale: bend * 2, xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' })
  // 面板棱上的提亮（菜单底下压得暗，不提的话弯折看不见）：本色只加到 1.1，其余按明暗加白。整条乘上去会把蓝冲成青
  const glow = (k: number) => [0, 1, 2].map((i) => [.21, .72, .07].map((v, j) => +(v * (k - 1.1) + (i === j ? 1.1 : 0)).toFixed(3)).join(' ') + ' 0 0').join(' ') + ' 0 0 0 0 1'
  // 按“多靠边”（蓝通道）把一层盖到下面那层上：a、b 是透明度的斜率和起点
  const over = (top: string, a: number, b: number, base: string, result: string) => [
    make('feColorMatrix', { in: 'm', type: 'matrix', values: `0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${a} 0 ${b}`, result: 'k' }), make('feComposite', { in: top, in2: 'k', operator: 'in', result: 'e' }), make('feMerge', { result }),
  ].map((e, i) => { if (i === 2) e.append(make('feMergeNode', { in: base }), make('feMergeNode', { in: 'e' })); return e })
  const tame = (t: string[], result: string) => { const e = make('feComponentTransfer', { in: 'mid', result }); t.forEach((v, i) => e.append(make('feFunc' + 'RGB'[i], { type: 'table', tableValues: v.split(' ').map((x) => +(+x * DYE[i][0] + DYE[i][1]).toFixed(4)).join(' ') }))); return e }
  // 有色玻璃：背后先糊匀，再折边，最后染色。先糊后染，所以整块匀净没有碎斑，又跟着背后明暗走
  if (dye) f.append(make('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: soft, result: 'mid' }), bent('mid'), tame(TAME, 'core'), make('feComposite', { operator: 'arithmetic', in: 'core', in2: 'bent', k1: 0, k2: .5, k3: EDGE / 2, k4: 0, result: 'sum' }), make('feComposite', { operator: 'arithmetic', in: 'sum', in2: 'mid', k1: 0, k2: 2, k3: -EDGE, k4: 0, result: 'edge' }), ...over('edge', 1.1, 0, 'core', 'both'))
  else if (!thick) f.append(bent('SourceGraphic'), make('feGaussianBlur', { stdDeviation: soft }), make('feColorMatrix', { type: 'matrix', values: solid }))
  // 面板上要读长文字，中间糊得重；从边上的清楚到中间多垫一层半糊的，否则像框里套框
  else f.append(
    make('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: soft }), make('feColorMatrix', { type: 'matrix', values: solid, result: 'mid' }),
    bent('SourceGraphic'), make('feGaussianBlur', { stdDeviation: 1.75 }), make('feColorMatrix', { type: 'matrix', values: glow(lift), result: 'rim' }),
    make('feGaussianBlur', { in: 'bent', stdDeviation: 8 }), make('feColorMatrix', { type: 'matrix', values: glow((1.1 + lift) / 2), result: 'half' }), ...over('half', 2, 0, 'mid', 'soft'), ...over('rim', 2, -1, 'soft', 'out'),
  )
  const made: Lens = { id, f, t, key, size }
  made.size(w, h); defsNode().append(f); return made
}
/** 不用了的滤镜留几份给下一个菜单、提示用，多了就删 */
const keep = (x?: Lens) => { if (x) { spare.push(x); if (spare.length > 12) spare.shift()!.f.remove() } }

// ---- 自动挂到页面上的每块玻璃 ----
const GLASS = '.clear, .float, .dye', worn = new Map<HTMLElement, { lens?: Lens }>()
function fit(e: HTMLElement) {
  const at = worn.get(e), w = Math.round(e.offsetWidth), h = Math.round(e.offsetHeight)
  if (!at) return
  if (!e.isConnected) { ro.unobserve(e); worn.delete(e); e.style.removeProperty('--lens'); keep(at.lens); return }
  if (w < 8 || h < 8) return
  const st = getComputedStyle(e), num = (k: string, d: number) => parseFloat(st.getPropertyValue(k)) || d, r = Math.max(2, Math.floor(Math.min(parseFloat(st.borderTopLeftRadius) || 0, w / 2, h / 2)))
  const was = at.lens, x = at.lens = lens(w, h, r, num('--soft', 3), num('--lift', 1.5), e.classList.contains('dye'), was), use = () => { if (at.lens === x && e.isConnected) { e.style.setProperty('--lens', `url(#${x.id})`); if (e.classList.contains('dye')) { e.style.setProperty('--round', r + 'px'); e.style.setProperty('--bare', 'var(--dye)') } } }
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
  new MutationObserver((list) => { for (const m of list) for (const n of m.addedNodes) if (n instanceof HTMLElement) { if (n.matches(GLASS)) wear(n); n.querySelectorAll<HTMLElement>(GLASS).forEach(wear) } }).observe(document.documentElement /* 窗口按钮挂在 body 外面 */, { childList: true, subtree: true })
  // 深浅两套棱的亮度不同（--lift）
  new MutationObserver(() => { for (const e of [...worn.keys()]) fit(e) }).observe(document.documentElement, { attributeFilter: ['data-theme'] })
}

// 焦点是键盘带进来的还是鼠标点的：输入框被点击也算 :focus-visible，只能自己记（搜索框用）
addEventListener('keydown', (e) => { if (e.key === 'Tab' || (e.ctrlKey && e.key.toLowerCase() === 'k')) document.documentElement.dataset.kbd = '' }, true)
addEventListener('pointerdown', () => { delete document.documentElement.dataset.kbd }, { capture: true, passive: true })

// ---- 手感：按下时玻璃鼓起来（CSS 的 [data-down]）并从触点亮起。都是一次性的，播完不留东西 ----
const DOWN = 130
document.addEventListener('pointerdown', (ev) => {
  const e = (ev.target as Element).closest?.<HTMLElement>('[data-press], .dye, .clear button, .clear, nav.glass button')
  if (!e || ev.button || flatNow() || (e as HTMLButtonElement).disabled || getComputedStyle(e).position === 'static') return
  const b = e.getBoundingClientRect(), i = document.createElement('i'), k = e.offsetWidth / b.width || 1
  i.className = 'lit'; i.ariaHidden = 'true'; i.style.cssText = `--x:${(ev.clientX - b.x) * k}px;--y:${(ev.clientY - b.y) * k}px;--d:${Math.min(96, Math.min(e.offsetWidth, e.offsetHeight) * .75)}px`
  e.append(i); e.dataset.down = ''
  // 点得再快也至少鼓起来 DOWN 毫秒，不然看不见
  const t0 = performance.now(), up = () => setTimeout(() => { delete e.dataset.down }, Math.max(0, DOWN - (performance.now() - t0)))
  const on = i.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, fill: 'both' })
  const off = () => { up(); removeEventListener('pointerup', off); removeEventListener('pointercancel', off); void on.finished.then(() => i.dataset.out ? undefined : i.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'both' }).finished).finally(() => i.dataset.out || i.remove()) }
  addEventListener('pointerup', off); addEventListener('pointercancel', off)
}, { passive: true })

// ---- 会飞的选中块 ----
/** 选中块平时是平的一块；切换时照 iOS 26 标签栏的真机录屏（docs/UI-语言.md 第 6 节）：
 *  起飞时颜色褪掉变成一片清玻璃，圆角方块鼓成饱满的椭圆，比槽还高；顺着方向被速度拉长、垂直方向压扁，冲到了再晃一下收住；
 *  经过的图标和字在里面放大、在边上卷起来带彩边；最后缩回去、颜色染回来。
 *  整片镜片逐帧提前画好（bake.ts），播放只挪位置，交给合成线程。用 backdrop-filter 实时折射的写法试过，显卡占用是这样的十倍，轻薄本会卡（2027-01-02）。 */
interface Box { x: number; y: number; w: number; h: number }
interface Fly { el: HTMLElement; to: Box; dx: number; dy: number; a: Animation; pos: [number, number][]; end(): void }
const flying = new Map<HTMLElement, Fly>()
const PICKS = ['aria-current', 'aria-selected', 'aria-pressed'], isOn = (v: string | null) => v !== null && v !== 'false'
const isPink = (e: Element) => getComputedStyle(e).getPropertyValue('--fly').trim() === 'pink'
/** host 的拷贝，每一项都当选中画，所以颜色、字重和落地后一模一样。路径之外的行只留空壳占位 */
function copy(host: HTMLElement, item: HTMLElement, lo: number, hi: number, side: 'x' | 'y') {
  const c = host.cloneNode(false) as HTMLElement, attr = PICKS.find((k) => isOn(item.getAttribute(k)))!, hb = host.getBoundingClientRect()
  for (const e of host.children) {
    const b = e.getBoundingClientRect(), a = side === 'y' ? b.top - hb.top : b.left - hb.left, size = side === 'y' ? b.height : b.width, near = a < hi && a + size > lo, k = e.cloneNode(near) as HTMLElement
    if (!near && e instanceof HTMLElement) Object.assign(k.style, { width: e.offsetWidth + 'px', height: e.offsetHeight + 'px', flex: 'none' })
    c.append(k)
  }
  c.querySelectorAll('.lit, [data-plate]').forEach((e) => e.remove())
  c.querySelectorAll('button, a').forEach((e) => e.setAttribute(attr, 'true')); c.querySelectorAll('img').forEach((e) => { e.crossOrigin = 'anonymous'; e.loading = 'eager'; e.decoding = 'sync' })
  c.classList.remove('clear', 'float', 'dye'); delete c.dataset.picks; delete c.dataset.fly; c.dataset.copy = ''; c.removeAttribute('id')
  // 拷贝挂在 body 下，靠外层页面才有的字体、留白和变量要带过去
  const st = getComputedStyle(host), { font, letterSpacing, color, padding, gap } = st
  for (const k of ['--bubble-ink', '--text', '--text-2', '--text-3']) c.style.setProperty(k, st.getPropertyValue(k))
  Object.assign(c.style, { font, letterSpacing, color, padding, gap, position: 'absolute', inset: '0 auto auto 0', margin: '0', maxWidth: 'none', maxHeight: 'none', width: host.offsetWidth + 'px', height: host.offsetHeight + 'px' })
  return c
}
/** 屏幕刷新率：提前画的帧数跟它一致，镜片和里面的图才不会错拍 */
let hz = 120
const clock = () => { const t: number[] = [], k = (x: number) => { t.push(x); if (t.length < 24) requestAnimationFrame(k); else { const d = t.slice(1).map((v, i) => v - t[i]).sort((a, b) => a - b)[6]; if (d > 3) hz = Math.min(240, Math.max(60, Math.round(1000 / d))) } }; requestAnimationFrame(k) }
/** 每个容器的底图。鼠标移上来就画，按下去时已经好了；内容会变，所以每次移上来重画 */
const strips = new WeakMap<HTMLElement, { at: number; strip?: Strip; wait: Promise<Strip | undefined> }>()
function ready(host: HTMLElement) {
  const old = strips.get(host); if (old && performance.now() - old.at < 1500) return old
  const item = PICKS.map((k) => [...host.querySelectorAll<HTMLElement>(`[${k}]`)].find((e) => isOn(e.getAttribute(k)))).find(Boolean); if (!item || !canBake) return
  const c = copy(host, item, -1e9, 1e9, 'y'), x: NonNullable<typeof old> = { at: performance.now(), strip: undefined, wait: Promise.resolve(undefined) }
  c.style.position = 'static'; c.dataset.theme = host.closest<HTMLElement>('[data-theme]')?.dataset.theme
  x.wait = snap(c, host.offsetWidth, host.offsetHeight, () => { c.scrollTop = host.scrollTop; c.scrollLeft = host.scrollLeft }).then((v) => (x.strip = v))
  strips.set(host, x); return x
}
if (canBake) setTimeout(() => requestIdleCallback(() => { clock(); warm() }, { timeout: 4000 }), 2500)
for (const k of ['pointerover', 'pointerdown', 'focusin']) document.addEventListener(k, (ev) => { const h = (ev.target as Element).closest?.<HTMLElement>('[data-picks]'); if (h && !flatNow() && !flying.has(h)) ready(h) }, { passive: true })
/** 容器背后看上去是什么颜色：从里往外把半透明的底色叠起来，叠到不透明为止 */
const rgba = (v: string) => v.match(/rgba?\(([^)]+)\)/)?.[1].match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]
const onto = (base: number[], top: string) => { const [r, g, b, a = 1] = rgba(top); return base.map((v, i) => v * (1 - a) + [r, g, b][i] * a) }
function behind(host: HTMLElement) {
  let c = [0, 0, 0], left = 1
  for (let e: HTMLElement | null = host; e && left > .01; e = e.parentElement) { const v = rgba(getComputedStyle(e).backgroundColor), a = v[3] ?? 1; c = c.map((x, i) => x + v[i] * a * left); left *= 1 - a }
  return c
}
/** from、to 是选中块在 host 可见范围里的位置（缩放前的像素）。host 的 data-fly：空 = 飞行中，真的选中块藏起来、选中项先当没选中画；land = 刚落地，不许有过渡 */
function fly(host: HTMLElement, item: HTMLElement, from: Box, to: Box) {
  const old = flying.get(host), hb = host.getBoundingClientRect(), z = hb.width / host.offsetWidth || 1, along = Math.abs(to.y - from.y) > Math.abs(to.x - from.x) ? 'y' : 'x'
  let vx = 0, vy = 0
  // 飞到一半又换：从当前位置、带着当前速度接着飞
  if (old) { const [p, v] = old.pos[Math.min(old.pos.length - 1, Math.max(0, Math.round(Number(old.a.currentTime ?? 0) / 1000 * HZ)))]; from = { ...old.to, x: old.to.x + old.dx * (1 - p), y: old.to.y + old.dy * (1 - p) }; vx = -old.dx * v; vy = -old.dy * v; old.end() }
  const dist = Math.hypot(to.x + to.w / 2 - from.x - from.w / 2, to.y + to.h / 2 - from.y - from.h / 2)
  if (flatNow() || dist < 4 || !to.w || !to.h) return
  const pink = isPink(item), make = (c: string, ...kids: HTMLElement[]) => { const e = document.createElement('i'); e.className = c; e.append(...kids); return e }
  // 底色、边、圆角直接抄静止的那块，落地时换回去看不出来
  host.dataset.fly = 'land'
  const st = getComputedStyle(host.querySelector(':scope > [data-plate]') ?? item), skin = { backgroundColor: st.backgroundColor, backgroundImage: st.backgroundImage, boxShadow: st.boxShadow }, round = parseFloat(st.borderTopLeftRadius) || 0
  const lo = (along === 'y' ? Math.min(from.y, to.y) : Math.min(from.x, to.x)) - 40, hi = (along === 'y' ? Math.max(from.y + from.h, to.y + to.h) : Math.max(from.x + from.w, to.x + to.w)) + 40
  const light = !!item.closest('[data-theme]')?.matches("[data-theme='light']"), bed = behind(host), cx = to.x + to.w / 2, cy = to.y + to.h / 2
  // 鼓起、拉长都按像素封顶，不然长条的列表项会胀出去一大截
  const [lng, wid] = along === 'x' ? [to.w, to.h] : [to.h, to.w], /* 每边鼓出 8px 是原生的；方块再横着多 4，才会冒出侧栏 */ lift = wid > 120 ? 12 : along === 'y' ? 24 : 16, rise = 16
  const dx = from.x + from.w / 2 - cx, dy = from.y + from.h / 2 - cy, { pos, out } = path(dist, lng + rise, wid + lift, -(vx * dx + vy * dy) / dist ** 2), n = Math.ceil(out.length / 4), ms = n / 60 * 1000
  const pose = (i: number) => {
    const { p, main, side, drift, up } = i >= out.length ? { p: 1, main: 1, side: 1, drift: 0, up: 0 } : out[Math.max(0, i)], q = 1 - p, k = Math.max(0, Math.min(1, q)), go = drift / dist
    const w = (to.w + (from.w - to.w) * k + (along === 'x' ? rise : lift) * up) * (along === 'x' ? main : side), h = (to.h + (from.h - to.h) * k + (along === 'x' ? lift : rise) * up) * (along === 'x' ? side : main)
    return { x: dx * (q - go), y: dy * (q - go), w, h, sx: w / to.w, sy: h / to.h, up }
  }
  const at = Array.from({ length: n + 1 }, (_, i) => pose(i === n ? out.length : i * 4))
  type Step = (typeof at)[number]
  // 静止的底色，和鼓满时的清玻璃：比背后亮一点，粉的留三成颜色
  const paint = skin.backgroundImage === 'none' ? skin.backgroundColor : skin.backgroundImage, sel = rgba(paint), [a0 = 1] = [sel[3]], flat = [...sel.slice(0, 3).map((v) => v / 255 * a0), a0]
  // 静止的块是上下渐变，底下那个颜色和顶上差多少
  const foot = rgba(paint.match(/rgba?\([^)]*\)/g)?.at(-1) ?? paint), fall = [...foot.slice(0, 3).map((v) => v / 255 * (foot[3] ?? 1)), foot[3] ?? 1].map((v, i) => v - flat[i])
  const clear = [...(pink ? bed.map((v, i) => (v + (255 - v) * (light ? .5 : .16)) * .56 + Math.min(255, sel[i] * 1.2) * .44) : onto(bed, paint).map((v) => light ? v + (255 - v) * .6 : v + (255 - v) * .05)).map((v) => v / 255), 1]
  const tone = (up: number) => { const k = Math.min(1, up * 1.15); return flat.map((v, i) => v + (clear[i] - v) * k) }
  // 中间放大多少：真机 1.15–1.2；长条的行按像素封顶，不然字会往两头跑
  const zoom = Math.min(pink ? .17 : .13, 9 / Math.max(to.w, to.h))
  const el = make('fly'), play = (e: HTMLElement, key: (f: Step) => Keyframe) => e.animate(at.map(key), { duration: ms, fill: 'forwards' })
  el.ariaHidden = 'true'; el.inert = true; el.dataset.theme = light ? 'light' : 'dark'
  el.style.cssText = `left:${hb.x / z + to.x}px;top:${hb.y / z + to.y}px;width:${to.w}px;height:${to.h}px;border-radius:${round}px`
  document.body.append(el); host.dataset.fly = ''
  const a = play(el, (f) => ({ transform: `translate(${f.x.toFixed(2)}px, ${f.y.toFixed(2)}px)` }))
  const full = (strip: Strip) => {
    const N = Math.max(2, Math.round(ms / 1000 * hz)), shots = Array.from({ length: N + 1 }, (_, i): Shot => { const f = pose(i === N ? out.length : Math.min(out.length - 1, Math.round(i / N * ms / 1000 * HZ))), side = Math.min(f.w, f.h) / 2; return { x: cx + f.x, y: cy + f.y, w: f.w, h: f.h, r: round + (side * .97 - round) * Math.min(1, f.up * 1.1), up: f.up, base: tone(f.up), fall: fall.map((v) => v * (1 - Math.min(1, f.up * 1.15))) } })
    // 四周留一样多的整数，镜片落地时正好对齐像素
    const room = (size: number, k: 'w' | 'h') => size + 2 * Math.ceil((Math.max(...shots.map((f) => f[k])) - size) / 2 + 24), W = room(to.w, 'w'), H = room(to.h, 'h')
    const reel = bake(strip, shots, { w: W, h: H, zoom, pull: .74, rim: .3, split: .1, rest: pink ? 1 : .6, shade: light ? .55 : 1, ink: pink && light ? [.66, .22, .43] : undefined }); if (!reel) return false
    const hold = make('fly-hold', reel.el); reel.el.className = 'fly-reel'; hold.style.cssText = `width:${W}px;height:${H}px;left:${(to.w - W) / 2}px;top:${(to.h - H) / 2}px`
    const cw = parseFloat(reel.el.style.width) / reel.cols, ch = parseFloat(reel.el.style.height) / Math.ceil(shots.length / reel.cols)
    const roll = reel.el.animate(shots.map((_, i) => ({ transform: `translate(${-(i % reel.cols) * cw}px, ${-Math.floor(i / reel.cols) * ch}px)`, easing: 'step-end' })), { duration: ms, fill: 'forwards' })
    if (a.startTime !== null) roll.startTime = a.startTime
    el.replaceChildren(hold); return true
  }
  /** 没有 HTML-in-Canvas 或底图还没好时先用的：没有折射，形状靠缩放 */
  const plain = () => {
    const c = copy(host, item, lo * z, hi * z, along), inner = make('fly-in', c), plate = make('fly-plate', inner), sheen = make('fly-sheen'), back = pink ? null : make('fly-back'), body = make('fly-body', ...(back ? [back] : []), plate, sheen)
    inner.style.cssText = `left:${-to.x}px;top:${-to.y}px;transform-origin:${cx}px ${cy}px`; Object.assign(plate.style, skin); if (back) back.style.background = `rgb(${bed.map(Math.round).join()})`
    el.append(body); c.scrollTop = host.scrollTop; c.scrollLeft = host.scrollLeft
    /** 抵消镜片自己的移动和缩放，再以镜片中心放大 */
    play(inner, (f) => ({ transform: `scale(${((1 + zoom * f.up) / f.sx).toFixed(4)}, ${((1 + zoom * f.up) / f.sy).toFixed(4)}) translate(${(-f.x).toFixed(2)}px, ${(-f.y).toFixed(2)}px)` }))
    play(body, (f) => ({ transform: `scale(${f.sx.toFixed(4)}, ${f.sy.toFixed(4)})` })), play(sheen, (f) => ({ opacity: f.up })); if (back) play(back, (f) => ({ opacity: Math.min(1, f.up * 5) }))
  }
  const got = ready(host); if (!got?.strip || !full(got.strip)) { plain(); void got?.wait.then((v) => { if (v && el.isConnected && a.playState !== 'finished') full(v) }) }
  // 不设起始时间：浏览器等这一帧真的画出来才一起开播。切页时主线程会忙上百毫秒，从现在算起会丢掉前半段
  const me: Fly = { el, to, dx, dy, a, pos, end() { if (flying.get(host) !== me) return; flying.delete(host); delete host.dataset.fly; el.remove() } }
  flying.set(host, me)
  a.onfinish = () => {
    if (flying.get(host) !== me) return
    // 真的那块先在底下画好，镜片再淡出：两块颜色形状都一样，淡的只是图标按原尺寸重画时差的半个像素
    flying.delete(host); host.dataset.fly = 'land'
    // 无色的底是半透明的，叠两层会深一下，直接换
    if (!pink) el.style.display = 'none'
    requestAnimationFrame(() => requestAnimationFrame(() => { if (!flying.has(host)) delete host.dataset.fly; el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' }).onfinish = () => el.remove() }))
  }
}

/** 带 data-picks 的容器里，一项取消选中、另一项选中，镜片就从旧的飞到新的。页面只加这个属性，不用写代码。
 *  选中看 aria-current / aria-selected / aria-pressed；容器或选中项上的 --fly 写 pink 是粉的，不写是无色 */
new MutationObserver((list) => {
  const moved = new Map<HTMLElement, { from?: HTMLElement; to?: HTMLElement }>()
  for (const m of list) {
    const e = m.target as HTMLElement, host = e.closest<HTMLElement>('[data-picks]'), now = isOn(e.getAttribute(m.attributeName!)); if (!host || now === isOn(m.oldValue)) continue
    const x = moved.get(host) ?? {}; x[now ? 'to' : 'from'] = e; moved.set(host, x)
  }
  for (const [host, { from, to }] of moved) {
    if (!from?.isConnected || !to?.isConnected) continue
    const b = host.getBoundingClientRect(), z = b.width / host.offsetWidth || 1
    const box = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return { x: (r.x - b.x) / z, y: (r.y - b.y) / z, w: r.width / z, h: r.height / z } }
    const a = box(from), t = box(to)
    // 旧的那项已经滚出可见范围：从边上飞进来，不从列表外面穿过
    if (host.scrollHeight > host.clientHeight + 1) a.y = Math.max(0, Math.min(host.clientHeight - a.h, a.y))
    if (host.scrollWidth > host.clientWidth + 1) a.x = Math.max(0, Math.min(host.clientWidth - a.w, a.x))
    fly(host, to, a, t)
  }
}).observe(document.documentElement, { subtree: true, attributeFilter: PICKS, attributeOldValue: true })
