/** 液态玻璃的边缘折射：靠边一圈把背后的内容往里拉弯，像真的玻璃棱。
 *  用位移贴图做，按尺寸缓存；元素不动、背后不动时不产生任何重绘。 */
import { useLayoutEffect, useRef, type RefObject } from 'react'

const NS = 'http://www.w3.org/2000/svg', cache = new Map<string, { f: SVGFilterElement; ready: boolean; wait: Promise<unknown> }>()
let defs: SVGSVGElement | undefined, seq = 0
/** 圆角矩形的折射滤镜。bezel 是弯折的边宽，bend 是最多往里偏多少像素 */
function lens(w: number, h: number, r: number, bezel: number, bend: number) {
  const key = [w, h, r, bezel, bend].join(), hit = cache.get(key)
  if (hit) { cache.delete(key); cache.set(key, hit); return hit }
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const ctx = c.getContext('2d')!, im = ctx.createImageData(w, h), d = im.data
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, px = x + .5 - w / 2, py = y + .5 - h / 2, qx = Math.abs(px) - w / 2 + r, qy = Math.abs(py) - h / 2 + r
    let nx = 0, ny = 0, depth: number
    if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy); depth = r - l; nx = qx / (l || 1); ny = qy / (l || 1) } else if (qx > qy) { depth = r - qx; nx = 1 } else { depth = r - qy; ny = 1 }
    const t = Math.min(1, Math.max(0, depth / bezel)), m = (1 - Math.sqrt(1 - (1 - t) ** 2)) * 127
    d[i] = 128 - Math.sign(px) * nx * m; d[i + 1] = 128 - Math.sign(py) * ny * m; d[i + 2] = 128; d[i + 3] = 255
  }
  ctx.putImageData(im, 0, 0)
  if (!defs) { defs = document.createElementNS(NS, 'svg'); defs.setAttribute('aria-hidden', 'true'); defs.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden'; document.body.append(defs) }
  const f = document.createElementNS(NS, 'filter'); f.id = 'lens' + ++seq
  const set = (e: Element, a: Record<string, string | number>) => { for (const k in a) e.setAttribute(k, String(a[k])); return e }
  set(f, { x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })
  const href = c.toDataURL(), im2 = new Image(); im2.src = href
  f.append(set(document.createElementNS(NS, 'feImage'), { href, x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'm' }), set(document.createElementNS(NS, 'feDisplacementMap'), { in: 'SourceGraphic', in2: 'm', scale: bend * 2, xChannelSelector: 'R', yChannelSelector: 'G' }))
  defs.append(f)
  // 贴图还没解码时就挂上去，Chromium 会把整条 backdrop-filter 当作无效，之后也不重算；所以等它就绪再用
  const made = { f, ready: false, wait: im2.decode().catch(() => {}).then(() => new Promise((r) => requestAnimationFrame(r))).then(() => { made.ready = true }) }
  cache.set(key, made)
  if (cache.size > 24) { const [k, old] = cache.entries().next().value!; cache.delete(k); old.f.remove() }
  return made
}
/** 给用了全局 class `clear` 的元素加折射。只给不缩放的常驻小控件用：做过 scale 动画的元素带位移滤镜，Chromium 会按缩放时的尺寸裁掉一块，所以菜单、弹窗不用 */
export function useLens(ref: RefObject<HTMLElement | null>, { bezel = 16, bend = 18 }: { bezel?: number; bend?: number } = {}) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let now: ReturnType<typeof lens> | undefined
    const ro = new ResizeObserver(() => {
      const w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight)
      if (w < 8 || h < 8 || w * h > 5e5) return el.style.removeProperty('--lens')
      const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2)
      const x = lens(w, h, r, Math.min(bezel, w / 2, h / 2), bend), use = () => { if (now === x) el.style.setProperty('--lens', `url(#${x.f.id})`) }
      now = x
      if (x.ready) use(); else void x.wait.then(use)
    })
    ro.observe(el)
    return () => { now = undefined; ro.disconnect(); el.style.removeProperty('--lens') }
  }, [])
}
