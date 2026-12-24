/** 弹幕渲染引擎，点播和直播共用。 */
import { Lanes, type Kind } from './lanes'
import { Sprites, type Sprite } from './sprites'
import { createPainter } from './gl'

export interface DanmakuItem {
  id: string
  /** 出现时间，秒（直播用 push，忽略此值） */
  time: number
  text: string
  /** 1-3 滚动 4 底部 5 顶部 6 逆向 7 高级（不支持就跳过） */
  mode: number
  /** 25 为标准 */
  size: number
  color: number
  /** 智能屏蔽权重 0-10 */
  weight?: number
  /** 自己发的，描边框 */
  mine?: boolean
  /** 直播表情弹幕图片 */
  image?: { url: string; w: number; h: number }
}
export interface DanmakuOptions { opacity: number; scale: number; speed: number; area: number; density: 'less' | 'normal' | 'all'; top: boolean; bottom: boolean; scroll: boolean; colorful: boolean; bold: boolean; weight: number; /** 底部留白占比，有字幕时让出位置 */ inset?: number }
export interface DanmakuEngine {
  /** 追加点播弹幕（按分段到达，内部去重排序） */
  add(items: DanmakuItem[]): void
  /** 立即上屏（直播、自己刚发的） */
  push(item: DanmakuItem): void
  clear(): void
  setOptions(o: Partial<DanmakuOptions>): void
  /** 点播时提供当前播放秒数。
   *  driven：播放、暂停、拖动、变速时由调用方调 wake()。这样暂停时引擎完全不运行；不传则低频轮询 */
  setClock(clock: () => { time: number; playing: boolean; rate: number }, driven?: boolean): void
  /** 播放状态变了，醒来看一眼 */
  wake(): void
  /** 命中测试：给画布内坐标，返回该处弹幕，用于悬停菜单（复制、点赞、屏蔽） */
  hit(x: number, y: number): DanmakuItem | null
  setVisible(v: boolean): void
  destroy(): void
}

/** 屏上的一条。坐标、尺寸都是物理像素 */
interface Live { item: DanmakuItem; kind: Kind; birth: number; end: number; v: number; w: number; h: number; y: number; sprite: Sprite }
/** 顶部、底部弹幕停留秒数 */
const HOLD = 4.5
const RASTER_MS = 2
const KINDS: Record<number, Kind> = { 1: 'scroll', 2: 'scroll', 3: 'scroll', 4: 'bottom', 5: 'top', 6: 'reverse' }

export function createDanmaku(container: HTMLElement, initial: DanmakuOptions): DanmakuEngine {
  const opt = { ...initial }
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;visibility:hidden'
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative'
  container.appendChild(canvas)
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true })
  if (!gl) { canvas.remove(); console.error('弹幕：显卡加速不可用'); const n = () => {}; return { add: n, push: n, clear: n, setOptions: n, setClock: n, hit: () => null, setVisible: n, wake: n, destroy: n } }

  let painter = createPainter(gl)
  const sprites = new Sprites(gl, getComputedStyle(container).fontFamily, opt.bold, () => { dirty = true; start() })
  let W = 0, H = 0, dpr = 1, unit = 1, laneH = 30
  let lanes!: Lanes
  let clock: (() => { time: number; playing: boolean; rate: number }) | null = null

  let driven = false

  /** 点播弹幕，按时间排序；next 指向下一条要出现的 */
  let list: DanmakuItem[] = []
  let next = 0
  const seen = new Set<string>()
  let alive: Live[] = []
  /** 直播瞬时过多时短暂排队，等轨道空出来 */
  let wait: { item: DanmakuItem; until: number }[] = []

  /** now：弹幕自己的时间轴，只在播放时走，倍速不影响它；media：平滑后的播放进度 */
  let now = 0, media = NaN, rate = 1, playing = true
  let raf = 0, timer = 0, last = 0, dirty = false, visible = true, lost = false, shown = false

  const lower = (t: number) => { let a = 0, b = list.length; while (a < b) { const m = (a + b) >> 1; if (list[m].time <= t) a = m + 1; else b = m } return a }
  const baseSpeed = () => (90 + W / dpr * 0.08) * dpr * opt.speed
  const ready = () => visible && !lost && W > 0 && H > 0

  function allowed(it: DanmakuItem) {
    const k = KINDS[it.mode]
    if (!k || (!it.image && !it.text.trim())) return false
    if (k === 'top' ? !opt.top : k === 'bottom' ? !opt.bottom : !opt.scroll) return false
    return !!it.mine || it.weight === undefined || it.weight >= opt.weight
  }
  function newLanes() {
    const less = opt.density === 'less'
    lanes = new Lanes({ width: W, height: Math.round(H * (1 - (opt.inset ?? 0))), laneH, area: opt.area, gap: less ? W * 0.3 : laneH * 0.7, layers: opt.density === 'all' ? 64 : 1 })
  }
  function spawn(it: DanmakuItem, birth: number) {
    const kind = KINDS[it.mode]
    const fixed = kind === 'top' || kind === 'bottom'
    let px = Math.max(8, Math.round(Math.min(it.size || 25, 64) * unit))
    let m: { lines: string[]; w: number; h: number }
    if (it.image) {
      const h = Math.min(it.image.h * unit, laneH * 2) || laneH
      m = { lines: [it.text], h: Math.round(h), w: Math.round(h * (it.image.w / it.image.h || 1)) }
    } else {
      m = sprites.measure(it.text, px)
      if (fixed && m.w > W) { px = Math.max(8, Math.floor(px * W / m.w * 0.98)); m = sprites.measure(it.text, px) }
    }
    const v = baseSpeed() * (1 + 0.3 * Math.min(1, m.w / (W * 0.6)))
    const end = birth + (fixed ? HOLD : (W + m.w) / v)
    const rows = Math.max(1, Math.ceil(m.h / laneH - 0.15))
    const y = lanes.place({ kind, birth, w: m.w, rows, v, hold: HOLD }, it.mine)
    if (y === null) return false
    if (end <= now) return true
    const color = opt.colorful ? it.color : 0xffffff
    const box = Math.min(rows, lanes.count) * laneH
    alive.push({ item: it, kind, birth, end, v, w: m.w, h: m.h, y: Math.round(y + (box - m.h) / 2), sprite: sprites.acquire(it.text, m, { px, color, mine: !!it.mine }, it.image?.url) })
    dirty = true
    return true
  }
  function drop() { for (const a of alive) sprites.release(a.sprite); alive = [] }

  /** 按当前进度重新铺满屏幕：拖动进度、缩放窗口、改设置之后调用 */
  function relay(keep: boolean) {
    const old = keep ? alive : []
    const births = new Map(old.map((a) => [a.item.id, a.birth]))
    const prev = alive
    alive = []
    dirty = true
    if (!ready()) { for (const a of prev) sprites.release(a.sprite); return }
    newLanes()
    const todo: { item: DanmakuItem; birth: number }[] = []
    if (clock && !Number.isNaN(media)) {
      next = lower(media)
      const span = Math.max(HOLD, 2.2 * W / baseSpeed()) * rate
      for (let i = next - 1; i >= 0 && list[i].time > media - span; i--) {
        const item = list[i], birth = births.get(item.id) ?? now - (media - item.time) / rate
        births.delete(item.id)
        if (allowed(item)) todo.push({ item, birth })
      }
    }
    for (const a of old) if (births.has(a.item.id) && allowed(a.item)) todo.push(a)
    todo.sort((a, b) => a.birth - b.birth)
    for (const t of todo) spawn(t.item, t.birth)
    // 先取新的再放旧的，相同文字不必重画
    for (const a of prev) sprites.release(a.sprite)
  }

  /** 推进时间。没有点播列表（直播也给了时钟）时，进度跳变不清掉屏上的弹幕 */
  function advance(dt: number) {
    if (!clock) { now += dt; playing = true; return }
    const c = clock()
    playing = c.playing
    rate = c.rate > 0 ? c.rate : 1
    if (Number.isNaN(media)) { media = c.time; relay(!list.length); return }
    const step = playing ? dt * rate : 0
    const err = c.time - (media + step)
    if (Math.abs(err) > (playing ? 0.6 * Math.max(1, rate) : 0.25)) { media = c.time; relay(!list.length); return }
    if (!playing) return
    // currentTime 本身有抖动，按帧间隔走再缓慢靠拢；视频卡住时自然停下
    const d = alive.length ? Math.max(0, step + err * Math.min(1, dt * 3)) : Math.max(0, step + err)
    media += d
    now += d / rate
  }

  function draw() {
    const snap = !playing
    painter.begin(W, H, opt.opacity)
    for (const fixedPass of [false, true]) {
      let any = false
      for (const a of alive) {
        const fixed = a.kind === 'top' || a.kind === 'bottom'
        if (fixed !== fixedPass) continue
        const s = a.sprite, p = s.page
        if (!p) continue
        let x = left(a)
        if (x >= W || x + a.w <= 0) continue
        if (snap || fixed) x = Math.round(x)
        if ((p.n + 1) * 8 > p.data.length) { const d = new Float32Array(p.data.length * 2); d.set(p.data); p.data = d }
        const o = p.n++ * 8, d = p.data
        d[o] = x; d[o + 1] = a.y; d[o + 2] = a.w; d[o + 3] = a.h; d[o + 4] = s.x; d[o + 5] = s.y; d[o + 6] = s.bw; d[o + 7] = s.bh
        any = true
      }
      if (any) for (const p of sprites.pages) painter.page(p)
    }
    dirty = false
  }
  const left = (a: Live) => a.kind === 'scroll' ? W - (now - a.birth) * a.v : a.kind === 'reverse' ? (now - a.birth) * a.v - a.w : (W - a.w) / 2

  function show(on: boolean) { if (on !== shown) { shown = on; canvas.style.visibility = on ? '' : 'hidden' } }

  function tick(t: number) {
    raf = 0
    if (!ready()) return
    const wasPlaying = playing
    advance(last ? Math.min(0.1, Math.max(0, (t - last) / 1000)) : 0)
    last = t
    if (playing !== wasPlaying) dirty = true

    if (clock) while (next < list.length && list[next].time <= media) {
      const it = list[next++]
      if (allowed(it) && !(it.mine && alive.some((a) => a.item.id === it.id))) spawn(it, now - (media - it.time) / rate)
    }
    if (wait.length) wait = wait.filter((q) => now < q.until && !spawn(q.item, now))
    let k = 0
    for (const a of alive) if (a.end > now) alive[k++] = a; else sprites.release(a.sprite)
    alive.length = k
    if (sprites.flush(RASTER_MS)) dirty = true

    if (alive.length) { show(true); if (playing || dirty) draw() }
    else if (shown) { draw(); show(false); sprites.trim() }

    if ((alive.length && playing) || sprites.pending || wait.length) raf = requestAnimationFrame(tick)
    else park()
  }
  /** 没有东西在动：停掉逐帧回调，只用定时器等下一条弹幕；driven 时暂停就彻底停下，等 wake() */
  function park() {
    last = 0
    clearTimeout(timer); timer = 0
    if (!clock || !list.length && !alive.length) return
    if (driven && !playing) return
    const soon = playing && next < list.length ? (list[next].time - media) / rate * 1000 : Infinity
    timer = window.setTimeout(start, Math.min(driven ? 500 : 80, Math.max(0, soon)))
  }
  function start() {
    clearTimeout(timer); timer = 0
    if (!raf && ready()) raf = requestAnimationFrame(tick)
  }

  function resize(w: number, h: number) {
    const cw = canvas.clientWidth, ch = canvas.clientHeight
    W = w; H = h
    if (!w || !h || !cw) { cancelAnimationFrame(raf); raf = 0; clearTimeout(timer); timer = 0; last = 0; return }
    canvas.width = w; canvas.height = h
    dpr = w / cw
    layout(ch)
    relay(true)
    if (alive.length && shown) { sprites.flush(4); draw() }
    start()
  }
  function layout(ch = canvas.clientHeight) {
    // 小窗口字小一点，全屏大一点
    unit = Math.min(1.15, Math.max(0.6, 0.45 + ch / 1700)) * dpr * opt.scale
    const px = Math.max(8, Math.round(25 * unit))
    laneH = Sprites.lineH(px) + Sprites.pad(px)
  }
  const ro = new ResizeObserver((es) => {
    const b = es[es.length - 1].devicePixelContentBoxSize[0]
    if (b.inlineSize !== W || b.blockSize !== H) resize(b.inlineSize, b.blockSize)
  })
  ro.observe(canvas, { box: 'device-pixel-content-box' })

  const onLost = (e: Event) => { e.preventDefault(); lost = true; drop(); sprites.reset(true); cancelAnimationFrame(raf); raf = 0; clearTimeout(timer); timer = 0; last = 0; show(false) }
  const onRestored = () => { lost = false; painter = createPainter(gl); relay(false); start() }
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)

  return {
    add(items) {
      const fresh = items.filter((i) => KINDS[i.mode] && !seen.has(i.id) && seen.add(i.id))
      if (!fresh.length) return
      list = list.concat(fresh).sort((a, b) => a.time - b.time)
      if (!clock || Number.isNaN(media)) { start(); return }
      next = lower(media)
      // 分段到得晚，补上本该已经在屏上的
      const span = 10 * rate
      if (fresh.some((i) => i.time <= media && i.time > media - span)) relay(true)
      start()
    },
    push(item) {
      if (!KINDS[item.mode]) return
      // 点播里自己刚发的记进列表，拖回来还能看到
      if (clock && item.mine && item.time > 0 && !seen.has(item.id)) {
        seen.add(item.id); list.splice(lower(item.time), 0, item)
        if (!Number.isNaN(media)) next = lower(media)
      }
      if (!ready() || document.hidden || !allowed(item) || alive.some((a) => a.item.id === item.id)) return
      if (!spawn(item, now) && wait.length < 80) wait.push({ item, until: now + 1.5 })
      start()
    },
    clear() {
      list = []; next = 0; seen.clear(); wait = []; drop(); media = NaN
      if (lanes) newLanes()
      dirty = true; start()
    },
    setOptions(o) {
      const before = { ...opt }
      for (const k in o) { const v = o[k as keyof DanmakuOptions]; if (v !== undefined) (opt as Record<string, unknown>)[k] = v }
      const changed = (Object.keys(opt) as (keyof DanmakuOptions)[]).filter((k) => opt[k] !== before[k])
      if (!changed.length) return
      dirty = true
      if (changed.some((k) => k !== 'opacity')) {
        if (changed.includes('scale')) sprites.reset()
        sprites.setBold(opt.bold)
        if (W) { layout(); relay(true) }
      }
      start()
    },
    setClock(c, d = false) { clock = c; driven = d; media = NaN; start() },
    wake: start,
    hit(x, y) {
      const px = x * dpr, py = y * dpr
      for (const top of [true, false]) for (let i = alive.length - 1; i >= 0; i--) {
        const a = alive[i]
        if ((a.kind === 'top' || a.kind === 'bottom') !== top) continue
        const l = left(a)
        if (px >= l && px <= l + a.w && py >= a.y && py <= a.y + a.h) return a.item
      }
      return null
    },
    setVisible(v) {
      if (v === visible) return
      visible = v
      if (v) { media = NaN; relay(false); start(); return }
      cancelAnimationFrame(raf); raf = 0; clearTimeout(timer); timer = 0; last = 0
      drop(); wait = []; show(false); sprites.trim()
    },
    destroy() {
      visible = false
      cancelAnimationFrame(raf); raf = 0; clearTimeout(timer)
      ro.disconnect()
      canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored)
      drop(); sprites.reset(); list = []; seen.clear(); wait = []
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      canvas.remove()
    },
  }
}
