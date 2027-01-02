import { cssZoom } from '@/lib/settings'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, Copy, Download, Minus, Plus, X } from 'lucide-react'
import { useViewer } from '.'
import { img } from '@/lib/format'
import { IconButton, Spinner, toast, toastError, useGhost } from '@/ui'
import s from './viewer.module.css'

export default function Viewer() {
  const { urls, index } = useViewer()
  if (!urls.length) return null
  return createPortal(<Overlay urls={urls} index={index} />, document.fullscreenElement ?? document.body)
}

const close = () => useViewer.setState({ urls: [], index: 0 })
const step = (d: number) => useViewer.setState((x) => ({ index: (x.index + d + x.urls.length) % x.urls.length }))
const fileName = (url: string) => decodeURIComponent(url.split('?')[0].split('/').pop()!.split('@')[0]) || 'image.jpg'

interface View { k: number; x: number; y: number }

function Overlay({ urls, index }: { urls: string[]; index: number }) {
  const url = urls[index]
  const stage = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null)
  useGhost(root)
  const [nat, setNat] = useState<{ url: string; w: number; h: number } | null>(null)
  const [failed, setFailed] = useState(''), [tries, setTries] = useState(0)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View>({ k: 1, x: 0, y: 0 })
  const [drag, setDrag] = useState(false)
  const size = nat?.url === url ? nat : null

  useLayoutEffect(() => {
    const e = stage.current!
    const ro = new ResizeObserver(() => setBox({ w: e.clientWidth, h: e.clientHeight }))
    ro.observe(e)
    return () => ro.disconnect()
  }, [])
  useEffect(() => { const prev = document.activeElement as HTMLElement | null; root.current!.focus(); return () => prev?.focus?.({ preventScroll: true }) }, [])
  // 缩略图条跟着当前张走
  useEffect(() => { root.current!.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [index])
  // 预取左右两张
  useEffect(() => { if (urls.length > 1) for (const d of [1, -1]) new Image().src = img(urls[(index + d + urls.length) % urls.length]) }, [index, urls])

  /** 长图：适应宽度会比整张放进窗口大得多，默认从顶部往下读 */
  const long = !!size && size.h / size.w > 2.2 && size.h > box.h
  const contain = size && box.w ? Math.min(1, box.w / size.w, box.h / size.h) : 1
  const fit = size && box.w ? (long ? Math.min(1, (box.w * 0.9) / size.w, 900 / size.w) : contain) : 1
  const min = Math.min(contain, 0.1), max = Math.max(8, fit * 4)

  /** 图比舞台小就居中，比舞台大就不许拖出边 */
  const clamp = (v: View): View => {
    if (!size) return v
    const axis = (pos: number, img: number, room: number) => (img <= room ? 0 : Math.min((img - room) / 2, Math.max(-(img - room) / 2, pos)))
    return { k: v.k, x: axis(v.x, size.w * v.k, box.w), y: axis(v.y, size.h * v.k, box.h) }
  }
  const reset = () => setView({ k: fit, x: 0, y: long && size ? (size.h * fit - box.h) / 2 : 0 })
  useLayoutEffect(() => { reset() }, [size, box.w, box.h])

  /** 以舞台上的 (cx, cy)（相对中心）为锚点缩放 */
  const zoom = (factor: number, cx = 0, cy = 0) => setView((v) => {
    const k = Math.min(max, Math.max(min, v.k * factor)), r = k / v.k
    return clamp({ k, x: cx - (cx - v.x) * r, y: cy - (cy - v.y) * r })
  })
  const point = (e: { clientX: number; clientY: number }) => { const r = stage.current!.getBoundingClientRect(); const z = cssZoom(); return [(e.clientX - r.left - r.width / 2) / z, (e.clientY - r.top - r.height / 2) / z] as const }
  const toggle = (cx = 0, cy = 0) => { if (Math.abs(view.k - fit) < 0.001) zoom((fit < 1 ? 1 : 2) / view.k, cx, cy); else reset() }

  const copy = () => window.bili.clipboard.writeImage(url).then((ok) => toast(ok ? '图片已复制' : '复制失败', { bad: !ok }), toastError)
  const save = () => window.bili.saveAs(url, fileName(url)).then((ok) => { if (ok) toast('已保存') }, toastError)

  const onKey = useRef<(e: KeyboardEvent) => void>(null)
  onKey.current = (e) => {
    const k = e.key
    if (k === 'Tab') {
      // 焦点留在看图器里，不跑到后面的页面
      const list = [...root.current!.querySelectorAll<HTMLElement>('button')], i = list.indexOf(document.activeElement as HTMLElement)
      e.preventDefault(); e.stopPropagation()
      return list[i < 0 ? 0 : (i + (e.shiftKey ? list.length - 1 : 1)) % list.length]?.focus()
    }
    // 看图时按键不传给播放器和页面
    e.stopPropagation()
    if (k === 'Enter' || (k === ' ' && (e.target as HTMLElement).closest('button'))) return
    e.preventDefault()
    if (k === 'Escape') close()
    else if (k === 'ArrowLeft') step(-1)
    else if (k === 'ArrowRight') step(1)
    else if (k === 'ArrowUp' || k === 'PageUp') setView((v) => clamp({ ...v, y: v.y + (k === 'PageUp' ? box.h * 0.85 : 120) }))
    else if (k === 'ArrowDown' || k === 'PageDown' || k === ' ') setView((v) => clamp({ ...v, y: v.y - (k === 'ArrowDown' ? 120 : box.h * 0.85) }))
    else if (k === '+' || k === '=') zoom(1.25)
    else if (k === '-') zoom(0.8)
    else if (k === '0') reset()
    else if (k === '1') zoom(1 / view.k)
    else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'c') copy()
    else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 's') save()
  }
  useEffect(() => { const k = (e: KeyboardEvent) => onKey.current!(e); addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [])

  const from = useRef<{ x: number; y: number; v: View; moved: boolean; onImg: boolean } | null>(null)
  return <div ref={root} className={s.viewer} role="dialog" aria-modal aria-label="看图" tabIndex={-1} onContextMenu={(e) => e.preventDefault()}>
    <div ref={stage} className={s.stage} data-drag={drag || undefined}
      onWheel={(e) => {
        // 长图滚轮往下读，按住 Ctrl 才缩放
        if (long && !e.ctrlKey) setView((v) => clamp({ ...v, y: v.y - e.deltaY }))
        else zoom(Math.exp(-e.deltaY * 0.0016), ...point(e))
      }}
      onPointerDown={(e) => { if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return; from.current = { x: e.clientX, y: e.clientY, v: view, moved: false, onImg: (e.target as HTMLElement).tagName === 'IMG' }; e.currentTarget.setPointerCapture(e.pointerId); setDrag(true) }}
      onPointerMove={(e) => { const f = from.current; if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y; if (Math.abs(dx) + Math.abs(dy) > 4) f.moved = true; if (f.moved) setView(clamp({ k: f.v.k, x: f.v.x + dx / cssZoom(), y: f.v.y + dy / cssZoom() })) }}
      onPointerUp={() => { const f = from.current; from.current = null; setDrag(false); if (f && !f.moved && !f.onImg) close() }}
      onPointerCancel={() => { from.current = null; setDrag(false) }}
      // 指针被舞台捕获后，双击的目标是舞台本身，只能按坐标判断点没点在图上
      onDoubleClick={(e) => {
        const r = stage.current!.querySelector('img')?.getBoundingClientRect()
        if (r && !(e.target as HTMLElement).closest('button') && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) toggle(...point(e))
      }}>
      {failed === url ? <div className={s.fail}><p>这张图没能加载出来</p><button type="button" onClick={() => { setFailed(''); setTries((n) => n + 1) }}>重新加载</button></div> : <>
        {!size && <span className={s.loading}><Spinner size={32} /></span>}
        <img key={url + tries} src={url} alt={`第 ${index + 1} 张图`} draggable={false} data-ok={!!size || undefined}
          style={size ? { width: size.w * view.k, height: size.h * view.k, transform: `translate(calc(-50% + ${view.x}px), calc(-50% + ${view.y}px))` } : undefined}
          onLoad={(e) => setNat({ url, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} onError={() => setFailed(url)} />
      </>}
      {urls.length > 1 && <>
        <button type="button" className={s.prev} aria-label="上一张" onClick={() => step(-1)}><ChevronLeft size={26} /></button>
        <button type="button" className={s.next} aria-label="下一张" onClick={() => step(1)}><ChevronRight size={26} /></button>
      </>}
    </div>
    <div className={s.bottom}>
      {urls.length > 1 && <div className={s.strip}>{urls.map((u, i) => <button type="button" key={u + i} aria-label={`第 ${i + 1} 张`} aria-current={i === index} onClick={() => useViewer.setState({ index: i })}><img src={img(u, 48, 48)} alt="" /></button>)}</div>}
      <div className={s.bar}>
        {urls.length > 1 && <span className="num">{index + 1} / {urls.length}</span>}
        {size && <span className="num">{size.w} × {size.h}{long ? '　长图' : ''}</span>}
        <i />
        <IconButton label="缩小" onClick={() => zoom(0.8)}><Minus size={20} /></IconButton>
        <button type="button" className={s.pct} title="适应窗口和原始大小切换" onClick={() => toggle()}>{Math.round(view.k * 100)}%</button>
        <IconButton label="放大" onClick={() => zoom(1.25)}><Plus size={20} /></IconButton>
        <button type="button" className={s.pct} onClick={() => zoom(1 / view.k)}>原图大小</button>
        <i />
        <IconButton label="复制图片" onClick={copy}><Copy size={20} /></IconButton>
        <IconButton label="另存为" onClick={save}><Download size={20} /></IconButton>
        <IconButton label="关闭" onClick={close}><X size={20} /></IconButton>
      </div>
    </div>
  </div>
}
