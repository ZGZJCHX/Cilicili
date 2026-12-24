/** 封面的颜色：播放窗口的背景、侧栏“正在播放”小卡。其余外壳玻璃一律无色，不从封面取色。
 *  模糊在画的时候做完，之后就是一张静止的图：不用 backdrop-filter，也不用 CSS filter，静止时零重绘。 */
import { useEffect, useRef } from 'react'
import { useSettings } from '@/lib/settings'
import { img } from '@/lib/format'
import s from './shell.module.css'

/** 封面先缩成 W×H，再糊进 GW×GH 的小画布，由它拉伸铺满；上下糊得比左右远，颜色不会分段 */
const W = 48, H = 64, GW = 16, GH = 32
const tmp = new OffscreenCanvas(GW, GH)
const light = () => document.documentElement.dataset.theme === 'light'

/** 先压窄明暗、封顶亮度，再往整体平均色靠近，不成彩条，字也总读得清。
 *  黄色压暗会发橄榄绿、显脏，所以深色下先用 #glow-warm 把绿往红蓝中间收：黄变琥珀，绿变青灰，灰和粉不变 */
function develop(ctx: CanvasRenderingContext2D, from: CanvasImageSource, dim: number) {
  const L = light(), t = tmp.getContext('2d')!
  t.filter = 'blur(4px)'; t.globalAlpha = 1; t.drawImage(from, 0, 0, W, H, -8, -8, GW + 16, GH + 16)
  t.filter = 'blur(12px)'; t.globalAlpha = .4; t.drawImage(from, 0, 0, W, H, -24, -24, GW + 48, GH + 48)
  ctx.globalCompositeOperation = 'source-over'
  ctx.filter = L ? 'saturate(2.2) contrast(.3) brightness(1.65)' : `url(#glow-warm) saturate(1.7) contrast(.66) brightness(${.62 * dim})`
  ctx.drawImage(tmp, 0, 0)
  ctx.filter = 'none'
  ctx.globalCompositeOperation = L ? 'source-over' : 'darken'; ctx.fillStyle = L ? '#ffffff40' : '#545454'; ctx.fillRect(0, 0, GW, GH)
}
function swap(box: HTMLElement, front: { current: number }, draw: (c: CanvasRenderingContext2D) => void) {
  const c = box.children, next = c[1 - front.current] as HTMLCanvasElement
  draw(next.getContext('2d')!)
  next.dataset.on = ''; delete (c[front.current] as HTMLElement).dataset.on
  front.current = 1 - front.current
}
/** part="window" 铺在播放窗口后面，压得更暗，不抢画面；part="now" 是侧栏的小卡 */
export function CoverGlow({ cover, part = 'window' }: { cover?: string; part?: 'window' | 'now' }) {
  const box = useRef<HTMLDivElement>(null), front = useRef(0), theme = useSettings((x) => x.theme)
  useEffect(() => {
    if (!cover) return
    let on = true
    const im = new Image()
    im.onload = () => { if (!on || !box.current) return; const c = new OffscreenCanvas(W, H); c.getContext('2d')!.drawImage(im, 0, 0, W, H); swap(box.current, front, (x) => develop(x, c, part === 'window' ? .72 : 1)) }
    im.src = img(cover, 320, 180)
    return () => { on = false }
  }, [cover, theme])
  // 滤镜是 develop 用的色彩矩阵：黄变琥珀，绿变青灰
  return <><svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden><filter id="glow-warm" colorInterpolationFilters="sRGB"><feColorMatrix values="1 0 0 0 0  .3 .45 .25 0 0  0 0 1 0 0  0 0 0 1 0" /></filter></svg><div ref={box} className={s.glow} data-part={part} aria-hidden><canvas width={GW} height={GH} /><canvas width={GW} height={GH} /></div></>
}
