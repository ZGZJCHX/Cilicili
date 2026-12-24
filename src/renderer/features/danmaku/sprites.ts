/** 弹幕文字位图：Canvas2D 画一次，存进 WebGL 图集，之后每帧只移动矩形。相同文字共用一份。 */
const PW = 4096, PH = 1024, MAX_PAGES = 24
interface Seg { x: number; w: number }
interface Shelf { y: number; h: number; free: Seg[] }
export interface Page { tex: WebGLTexture; shelves: Shelf[]; top: number; data: Float32Array; n: number }
interface Style { px: number; color: number; mine: boolean }
export interface Sprite {
  key: string; lines: string[]; style: Style
  w: number; h: number; pad: number
  /** 图集里的位置；page 为 null 表示还没画 */
  page: Page | null; x: number; y: number; bw: number; bh: number
  refs: number; queued: boolean; image?: HTMLImageElement
}
const css = (c: number) => '#' + (c & 0xffffff).toString(16).padStart(6, '0')
const luma = (c: number) => ((c >> 16 & 255) * 0.299 + (c >> 8 & 255) * 0.587 + (c & 255) * 0.114) / 255

export class Sprites {
  readonly pages: Page[] = []
  private map = new Map<string, Sprite>()
  /** 没人用但仍留着的，按时间先后 */
  private idle = new Map<string, Sprite>()
  private queue: Sprite[] = []
  private widths = new Map<string, number>()
  private images = new Map<string, HTMLImageElement>()
  private canvas = new OffscreenCanvas(1024, 128)
  private ctx = this.canvas.getContext('2d', { willReadFrequently: true })!
  private font = ''
  constructor(private gl: WebGL2RenderingContext, private family: string, private bold: boolean, private wake: () => void) {}

  setBold(b: boolean) { if (b !== this.bold) { this.bold = b; this.reset() } }
  /** 全部作废（字号、粗细变化或显卡上下文丢失）；调用方随后重新铺设 */
  reset(lost = false) {
    if (!lost) for (const p of this.pages) this.gl.deleteTexture(p.tex)
    this.pages.length = 0; this.map.clear(); this.idle.clear(); this.queue.length = 0; this.widths.clear()
  }
  get pending() { return this.queue.length > 0 }

  private setFont(px: number) {
    const f = `${this.bold ? 700 : 500} ${px}px ${this.family}`
    if (f !== this.font) this.ctx.font = this.font = f
  }
  private width(text: string, px: number) {
    const k = px + '|' + text
    let w = this.widths.get(k)
    if (w === undefined) {
      this.setFont(px); w = Math.ceil(this.ctx.measureText(text).width)
      if (this.widths.size > 8000) this.widths.clear()
      this.widths.set(k, w)
    }
    return w
  }
  static pad(px: number) { return Math.ceil(px * 0.12) + 2 }
  static lineH(px: number) { return Math.round(px * 1.22) }

  /** 只算尺寸，不占位 */
  measure(text: string, px: number) {
    const lines = text.includes('\n') ? text.split(/\r?\n/).slice(0, 12) : [text]
    let w = 0
    for (const l of lines) w = Math.max(w, this.width(l, px))
    const pad = Sprites.pad(px)
    return { lines, w: w + pad * 2, h: Sprites.lineH(px) * lines.length + pad * 2 }
  }
  acquire(text: string, m: { lines: string[]; w: number; h: number }, style: Style, image?: string): Sprite {
    const key = image ? `${image}|${m.w}x${m.h}` : `${style.px}|${style.color}|${style.mine ? 1 : 0}|${text}`
    let s = this.map.get(key)
    if (!s) {
      s = { key, lines: m.lines, style, w: m.w, h: m.h, pad: Sprites.pad(style.px), page: null, x: 0, y: 0, bw: 0, bh: 0, refs: 0, queued: false }
      this.map.set(key, s)
      if (image) this.load(s, image)
    }
    s.refs++
    this.idle.delete(key)
    if (!s.page) this.enqueue(s)
    return s
  }
  release(s: Sprite) {
    if (--s.refs > 0 || this.map.get(s.key) !== s) return
    if (s.page) this.idle.set(s.key, s)
    else if (!s.image) this.map.delete(s.key)
  }
  private enqueue(s: Sprite) {
    if (s.queued || (s.image && !s.image.complete)) return
    s.queued = true; this.queue.push(s)
  }
  private load(s: Sprite, url: string) {
    let img = this.images.get(url)
    if (!img) {
      img = new Image(); img.crossOrigin = 'anonymous'; img.src = url.replace(/^(http:)?\/\//, 'https://')
      if (this.images.size > 120) this.images.delete(this.images.keys().next().value!)
      this.images.set(url, img)
    }
    s.image = img
    if (img.complete) return
    const done = () => { if (s.refs > 0 && this.map.get(s.key) === s) { this.enqueue(s); this.wake() } }
    img.addEventListener('load', done, { once: true }); img.addEventListener('error', done, { once: true })
  }

  /** 在时间预算内画掉排队的文字，返回是否有新内容 */
  flush(budget: number) {
    if (!this.queue.length) return false
    const end = performance.now() + budget
    let i = 0
    while (i < this.queue.length) {
      const s = this.queue[i++]
      s.queued = false
      if (s.refs > 0 && !s.page) this.raster(s)
      if (performance.now() > end) break
    }
    this.queue.splice(0, i)
    return true
  }
  private raster(s: Sprite) {
    // 超长文字按图集宽度缩小存放
    const k = Math.min(1, (PW - 2) / s.w, (PH - 2) / s.h)
    const bw = Math.ceil(s.w * k), bh = Math.ceil(s.h * k)
    const spot = this.alloc(bw + 1, bh + 1)
    if (!spot) return
    if (this.canvas.width <= bw || this.canvas.height <= bh) {
      this.canvas.width = Math.max(this.canvas.width, bw + 1); this.canvas.height = Math.max(this.canvas.height, bh + 1); this.font = ''
    }
    const c = this.ctx
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, bw + 1, bh + 1); c.setTransform(k, 0, 0, k, 0, 0)
    if (s.image?.naturalWidth) { c.imageSmoothingQuality = 'high'; c.drawImage(s.image, 0, 0, s.w, s.h) }
    else this.text(s)
    const gl = this.gl
    gl.bindTexture(gl.TEXTURE_2D, spot.page.tex)
    // 直接传画布，比 getImageData 再上传快 5 倍
    gl.texSubImage2D(gl.TEXTURE_2D, 0, spot.x, spot.y, bw + 1, bh + 1, gl.RGBA, gl.UNSIGNED_BYTE, this.canvas)
    s.page = spot.page; s.x = spot.x; s.y = spot.y; s.bw = bw; s.bh = bh
  }
  private text(s: Sprite) {
    const c = this.ctx, { px, color, mine } = s.style, lh = Sprites.lineH(px)
    this.setFont(px)
    c.textBaseline = 'alphabetic'; c.lineJoin = 'round'; c.miterLimit = 2
    const edge = luma(color) < 0.22 ? '255,255,255' : '0,0,0'
    const each = (f: (t: string, x: number, y: number) => void) => s.lines.forEach((t, i) => f(t, s.pad, s.pad + Math.round(px * 0.97) + i * lh))
    // 外圈淡影保证亮画面上可读，内圈实描边保证笔画利落
    c.strokeStyle = `rgba(${edge},.28)`; c.lineWidth = px * 0.22; each((t, x, y) => c.strokeText(t, x, y))
    c.strokeStyle = `rgba(${edge},.8)`; c.lineWidth = Math.max(1.5, px * 0.1); each((t, x, y) => c.strokeText(t, x, y))
    c.fillStyle = css(color); each((t, x, y) => c.fillText(t, x, y))
    if (mine) {
      const t = Math.max(1, Math.round(px / 18))
      c.strokeStyle = css(color); c.lineWidth = t; c.beginPath(); c.roundRect(t / 2, t / 2, s.w - t, s.h - t, px * 0.2); c.stroke()
    }
  }

  private alloc(w: number, h: number) {
    let r = this.fit(w, h)
    if (!r && this.pages.length < 3) { this.addPage(); r = this.fit(w, h) }
    while (!r) {
      const old = this.idle.values().next().value
      if (!old) break
      this.evict(old); r = this.fit(w, h)
    }
    if (!r && this.pages.length < MAX_PAGES) { this.addPage(); r = this.fit(w, h) }
    return r
  }
  private fit(w: number, h: number) {
    const hh = Math.min(PH, Math.ceil(h / 8) * 8)
    const take = (page: Page, sh: Shelf) => {
      for (let i = 0; i < sh.free.length; i++) {
        const g = sh.free[i]
        if (g.w < w) continue
        const x = g.x
        g.x += w; g.w -= w
        if (!g.w) sh.free.splice(i, 1)
        return { page, x, y: sh.y }
      }
      return null
    }
    for (const p of this.pages) for (const sh of p.shelves) if (sh.h >= hh && sh.h <= hh + 16) { const r = take(p, sh); if (r) return r }
    for (const p of this.pages) if (p.top + hh <= PH) { const sh = { y: p.top, h: hh, free: [{ x: 0, w: PW }] }; p.shelves.push(sh); p.top += hh; return take(p, sh) }
    for (const p of this.pages) for (const sh of p.shelves) if (sh.h >= hh && sh.free[0]?.w === PW) return take(p, sh)
    return null
  }
  private evict(s: Sprite) {
    this.idle.delete(s.key); this.map.delete(s.key)
    const sh = s.page?.shelves.find((v) => v.y === s.y)
    if (!s.page || !sh) return
    const w = s.bw + 1
    let i = sh.free.findIndex((g) => g.x > s.x)
    if (i < 0) i = sh.free.length
    sh.free.splice(i, 0, { x: s.x, w })
    for (const k of [i, i - 1]) {
      const a = sh.free[k], b = sh.free[k + 1]
      if (a && b && a.x + a.w === b.x) { a.w += b.w; sh.free.splice(k + 1, 1) }
    }
    s.page = null
  }
  private addPage() {
    const gl = this.gl, tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, PW, PH)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    this.pages.push({ tex, shelves: [], top: 0, data: new Float32Array(8 * 128), n: 0 })
  }
  /** 没有弹幕在屏上时归还多余显存 */
  trim() {
    if (this.pages.length <= 2) return
    this.reset()
  }
}
export const ATLAS = [PW, PH] as const
