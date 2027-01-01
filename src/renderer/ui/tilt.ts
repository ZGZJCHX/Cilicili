/** 卡片悬停：封面、标题、作者整块浮起一片有色玻璃底板，grid 卡随鼠标轻微倾斜。
 *  全站一个事件代理，不经过 React：带 data-plate="grid|row" 的元素是悬停范围（自己不变形，矩形一直准），里面 data-lift 的元素装底板并倾斜。
 *  row 只出底板。弹簧停稳就不再要下一帧；离开后底板、transform、will-change 全部撤掉，静止零重绘。 */
import { img } from '@/lib/format'
import s from './ui.module.css'

const MAX = 10, SCALE = 1.02 // 从中心到边缘 5°
const now = () => performance.now(), root = document.documentElement
const calm = matchMedia('(prefers-reduced-motion: reduce)')
export const flatNow = () => calm.matches || root.hasAttribute('data-still') || root.hasAttribute('data-idle')

// ---- 底板颜色：封面缩成 32×18 取色，挑最主要的色相；明度固定、浓度封顶，字在上面总读得清 ----
const tones = new Map<string, Promise<[number, number] | null>>()
const lin = (v: number) => ((v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
function tone(cover: string) {
  let t = tones.get(cover)
  if (!t) {
    if (tones.size > 400) tones.delete(tones.keys().next().value!)
    tones.set(cover, t = new Promise((done) => {
      const im = new Image(); im.crossOrigin = 'anonymous'
      im.onerror = () => { tones.delete(cover); done(null) }
      im.onload = () => {
        try {
          const c = new OffscreenCanvas(32, 18).getContext('2d')!; c.drawImage(im, 0, 0, 32, 18)
          const d = c.getImageData(0, 0, 32, 18).data, bins = Array.from({ length: 12 }, () => [0, 0, 0])
          for (let i = 0; i < d.length; i += 4) {
            const r = lin(d[i]), g = lin(d[i + 1]), b = lin(d[i + 2])
            const l = Math.cbrt(.4122 * r + .5363 * g + .0815 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), n = Math.cbrt(.0883 * r + .2817 * g + .63 * b)
            const x = 1.978 * l - 2.4286 * m + .4506 * n, y = .0259 * l + .7828 * m - .8087 * n, k = bins[Math.floor((Math.atan2(y, x) / Math.PI + 1) * 6) % 12]
            k[0] += x; k[1] += y; k[2] += Math.hypot(x, y)
          }
          // 取占得最多的一段色相连同左右两段：平均整张图会互相抵消成灰
          const at = bins.reduce((m, k, i) => (k[2] > bins[m][2] ? i : m), 0), near = [bins[(at + 11) % 12], bins[at], bins[(at + 1) % 12]]
          const A = near.reduce((v, k) => v + k[0], 0), B = near.reduce((v, k) => v + k[1], 0)
          done([Math.hypot(A, B) / (32 * 18), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360])
        } catch { done(null) }
      }
      im.src = img(cover, 32, 18)
    }))
  }
  return t
}
function css([c, h]: [number, number]) {
  if (document.documentElement.dataset.theme === 'light') return `oklch(.925 ${(c < .006 ? c : Math.min(.055, .014 + c * 1.6)).toFixed(3)} ${h.toFixed(0)})`
  if (h > 80 && h < 128) h = h < 104 ? 72 : 140 // 黄压暗会发橄榄色：偏黄的收到琥珀，偏绿的收到绿
  // c 是全图平均，暗封面会被稀释成灰，所以有颜色就给个底数；几乎没颜色的才保持无色。橙到绿这一段压暗后最显脏，浓度压得更低
  return `oklch(.345 ${(c < .006 ? c : Math.min(h > 25 && h < 155 ? .062 : .092, .024 + c * 3)).toFixed(3)} ${h.toFixed(0)})`
}

// ---- 每张浮起的卡 ----
const REST = [0, 0, 1], EPS = [.01, .01, .0002]
interface Lift { card: HTMLElement; el: HTMLElement; plate: HTMLElement; grid: boolean; hover: boolean; focus: boolean; v: number[]; d: number[]; to: number[]; moving: boolean; timer: number; undo: (() => void)[] }
const lifts = new Map<HTMLElement, Lift>()
let hot: Lift | null = null, frame = 0, last = 0, scrolled = -1e9, rest = 0, px = -1, py = -1

function raise(card: HTMLElement): Lift | null {
  const old = lifts.get(card)
  if (old) { clearTimeout(old.timer); old.timer = 0; card.dataset.lifted = ''; old.plate.dataset.on = ''; return old }
  const el = card.querySelector<HTMLElement>('[data-lift]'); if (!el) return null
  const grid = card.dataset.plate === 'grid', make = (c: string) => { const i = document.createElement('i'); i.className = c; i.ariaHidden = 'true'; return i }
  const plate = make(s.plate), undo: (() => void)[] = []
  if (!grid) plate.dataset.flat = ''
  // 屏外跳过绘制的格子会把底板裁掉，浮起期间放开
  for (let p: HTMLElement | null = card, i = 0; p && i < 3; p = p.parentElement, i++) if (getComputedStyle(p).contentVisibility === 'auto') { const q = p; q.style.contentVisibility = 'visible'; undo.push(() => { q.style.contentVisibility = '' }) }
  el.append(plate)
  void plate.offsetWidth // 先按透明落一次，淡入才有起点
  plate.dataset.on = ''
  card.dataset.lifted = ''
  const l: Lift = { card, el, plate, grid, hover: false, focus: false, v: [...REST], d: [0, 0, 0], to: [...REST], moving: false, timer: 0, undo }
  lifts.set(card, l)
  const src = el.querySelector('img')?.src
  if (src) void tone(src).then((t) => { if (t) plate.style.backgroundColor = css(t) })
  return l
}
function lower(l: Lift) {
  if (l.hover || l.focus || l.timer) return
  delete l.card.dataset.lifted; delete l.plate.dataset.on;
  aim(l, REST)
  l.timer = window.setTimeout(() => { l.timer = -1; finish(l) }, 240)
}
function finish(l: Lift) {
  if (l.timer !== -1 || l.moving) return
  l.plate.remove(); l.el.style.transform = l.el.style.willChange = ''; l.undo.forEach((f) => f()); lifts.delete(l.card)
}
function aim(l: Lift, to: number[]) {
  to.forEach((x, i) => { l.to[i] = x })
  if (l.moving || !l.to.some((x, i) => Math.abs(x - l.v[i]) > EPS[i])) return
  l.moving = true; l.el.style.willChange = 'transform'
  if (!frame) { last = now(); frame = requestAnimationFrame(tick) }
}
function tick(t: number) {
  const dt = Math.min(.032, Math.max(.001, (t - last) / 1000)); last = t; let more = false
  for (const l of [...lifts.values()]) {
    if (!l.moving) continue
    // 跟手时临界阻尼，离开时软一点、略微过头再回正
    const w = l.hover ? 20 : 15, z = l.hover ? 1 : .62, n = Math.ceil(dt / .004), h = dt / n
    let still = true
    for (let i = 0; i < 3; i++) {
      for (let k = 0; k < n; k++) { l.d[i] += (w * w * (l.to[i] - l.v[i]) - 2 * z * w * l.d[i]) * h; l.v[i] += l.d[i] * h }
      if (Math.abs(l.to[i] - l.v[i]) > EPS[i] || Math.abs(l.d[i]) > EPS[i] * 20) still = false
    }
    if (still) { l.v = [...l.to]; l.d.fill(0); l.moving = false; l.el.style.willChange = '' }
    const [x, y, k] = l.v
    l.el.style.transform = x || y || k !== 1 ? `perspective(1100px) rotateX(${x.toFixed(3)}deg) rotateY(${y.toFixed(3)}deg) scale(${k.toFixed(4)})` : ''
    if (still) finish(l); else more = true
  }
  frame = more ? requestAnimationFrame(tick) : 0
}
function cool() { if (!hot) return; const l = hot; hot = null; l.hover = false; lower(l) }
function move(e: PointerEvent) {
  if (e.pointerType === 'touch') return
  over(e.target as Element, px = e.clientX, py = e.clientY)
}
function over(at: Element, cx: number, cy: number) {
  // 卡片的菜单开着：底板留着，先回正
  if (hot && at.closest?.('[data-hold]')) { aim(hot, REST); return }
  const card = at.closest?.<HTMLElement>('[data-plate]') ?? null
  if (hot && hot.card !== card) cool()
  if (!card || (!hot && now() - scrolled < 150)) return
  if (!hot) { hot = raise(card); if (!hot) return; hot.hover = true }
  if (!hot.grid) return
  if (flatNow()) { aim(hot, REST); return }
  const r = card.getBoundingClientRect(), w = hot.el.offsetWidth, h = hot.el.offsetHeight, unit = r.width / card.offsetWidth || 1
  const x = Math.min(1, Math.max(0, (cx - r.left) / unit / w)), y = Math.min(1, Math.max(0, (cy - r.top) / unit / h))
  aim(hot, [(.5 - y) * MAX, (x - .5) * MAX, SCALE])
}
document.addEventListener('pointermove', move, { passive: true })
root.addEventListener('pointerleave', () => { px = -1; cool() })
// 滚动时撤底板；停下后鼠标下面换了一张卡，不用再动鼠标就浮起
const settle = () => { rest = 0; const e = px < 0 ? null : document.elementFromPoint(px, py); if (e) over(e, px, py) }
document.addEventListener('scroll', () => { scrolled = now(); cool(); clearTimeout(rest); rest = window.setTimeout(settle, 160) }, { capture: true, passive: true })
// 键盘走到卡片上：同一块底板，不倾斜
document.addEventListener('focusin', (e) => { const c = e.target as HTMLElement; if (c.dataset?.plate && c.matches(':focus-visible')) { const l = raise(c); if (l) l.focus = true } })
document.addEventListener('focusout', (e) => { const l = lifts.get(e.target as HTMLElement); if (l?.focus) { l.focus = false; lower(l) } })
