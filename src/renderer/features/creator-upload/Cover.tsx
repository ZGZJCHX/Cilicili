import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Crop as CropIcon, ImageUp, ScanLine, StepBack, StepForward } from 'lucide-react'
import { Button, Dialog, IconButton, Slider, Spinner, toastError } from '@/ui'
import { duration, img } from '@/lib/format'
import { CENTER, RATIO, grabFrame, openImage, render, sampleFrames, type Frame } from './image'
import { cropRect, type Cover, type Crop } from './payload'
import { VIDEO_TYPES, files, sources } from './store'
import s from './upload.module.css'

const COUNT = 6
const cache = new Map<string, Frame[]>()
/** path：用来截图的视频；没有本地文件时只能上传图片 */
export function CoverField({ k, cover, path, auto, bad, onChange }: { k: string; cover: Cover | null; path?: string; /** 还没封面时自动取一帧 */ auto: boolean; bad?: boolean; onChange(c: Cover): void }) {
  const file = path ? files.get(path) : undefined
  const [frames, setFrames] = useState<Frame[]>(() => (path && cache.get(path)) || []), [note, setNote] = useState('')
  const [dialog, setDialog] = useState<'frame' | 'crop' | null>(null), [busy, setBusy] = useState(false)
  const pick = useRef<HTMLInputElement>(null), again = useRef<HTMLInputElement>(null), [, redraw] = useState(0), want = useRef(auto && !cover), change = useRef(onChange)
  change.current = onChange; want.current = auto && !cover
  const use = (b: ImageBitmap) => { sources.set(k, b); change.current({ wide: render(b, 'wide', CENTER), tall: render(b, 'tall', CENTER) }) }
  const at = async (sec: number) => { if (!file) return; setBusy(true); try { use(await grabFrame(file, sec)) } catch (e) { toastError(e) } finally { setBusy(false) } }
  useEffect(() => {
    setNote('')
    if (!path || !file) return setFrames([])
    const have = cache.get(path)
    if (have) return setFrames(have)
    const stop = new AbortController(), got: Frame[] = []
    setFrames([])
    sampleFrames(file, COUNT, stop.signal, (f) => { got.push(f); setFrames([...got]) })
      .then(() => { if (stop.signal.aborted) return; cache.set(path, got); if (want.current && got[1]) void at(got[1].at) }, (e) => { if (!stop.signal.aborted) setNote(e.message) })
    return () => stop.abort()
  }, [path, file])
  const upload = async (f?: File) => { if (!f) return; try { use(await openImage(f)); setDialog('crop') } catch (e) { toastError(e) } }
  const src = sources.get(k)
  const box = (body: ReactNode) => <button type="button" className={s.coverbox} data-bad={bad || undefined} data-empty={!cover || undefined} aria-label={cover ? '更换封面' : '选择封面'} onClick={() => (file && !note ? setDialog('frame') : pick.current?.click())}>
    {body}{busy && <i className={s.cbusy}><Spinner /></i>}
  </button>
  return <div>
    {cover?.tall ? <div className={s.pair}>
      <figure>{box(<img src={img(cover.wide, 520, 292)} alt="封面 16:9" />)}<figcaption>16:9　首页和播放页</figcaption></figure>
      <figure>{box(<img src={img(cover.tall, 400, 300)} alt="封面 4:3" />)}<figcaption>4:3　个人空间</figcaption></figure>
    </div> : box(cover ? <img src={img(cover.wide, 520, 292)} alt="封面 16:9" /> : <span><ImageUp size={26} />{file && !note ? '从视频截取封面' : '上传封面图'}{!path && <small>选好视频后会自动取一帧</small>}</span>)}
    {file && !note && <div className={s.frames}>{Array.from({ length: COUNT }, (_, i) => frames[i] ? <button key={i} type="button" aria-label={`用 ${duration(frames[i].at)} 的画面做封面`} title={duration(frames[i].at)} onClick={() => void at(frames[i].at)}><img src={frames[i].url} alt="" /></button> : <i key={i} />)}</div>}
    {note && <p className={s.hint}>{note}</p>}
    {((file && !note) || path || cover) && <div className={s.row}>
      {file && !note && <Button small icon={<ScanLine size={16} />} onClick={() => setDialog('frame')}>截取画面</Button>}
      {(cover || path) && !(note && !cover) && <Button small icon={<ImageUp size={16} />} onClick={() => pick.current?.click()}>上传图片</Button>}
      {path && !file && <Button small icon={<ScanLine size={16} />} onClick={() => again.current?.click()}>打开原视频截图</Button>}
      {src && cover && <Button small icon={<CropIcon size={16} />} onClick={() => setDialog('crop')}>调整取景</Button>}
    </div>}
    <input ref={pick} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = '' }} />
    {/* 重启后只剩路径，重新选中原文件才能读画面；只截图，不会重新上传 */}
    <input ref={again} type="file" accept={VIDEO_TYPES} hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && path) { files.set(path, f); cache.delete(path); redraw((n) => n + 1) } }} />
    {dialog === 'frame' && file && <FrameDialog file={file} onClose={() => setDialog(null)} onUse={(b) => { use(b); setDialog(null) }} />}
    {dialog === 'crop' && src && <CropDialog src={src} onClose={() => setDialog(null)} onUse={(c) => { onChange(c); setDialog(null) }} />}
  </div>
}

function FrameDialog({ file, onClose, onUse }: { file: File; onClose(): void; onUse(b: ImageBitmap): void }) {
  const v = useRef<HTMLVideoElement>(null), [url, setUrl] = useState(''), [t, setT] = useState(0), [d, setD] = useState(0)
  useEffect(() => { const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u) }, [file])
  const go = (x: number) => { const n = Math.min(Math.max(0, x), Math.max(0, d - 0.05)); setT(n); if (v.current) v.current.currentTime = n }
  return <Dialog open title="截取封面" width={960} onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" disabled={!d} onClick={() => void createImageBitmap(v.current!).then(onUse, toastError)}>用这一帧</Button></>}>
    <video ref={v} className={s.stage} src={url || undefined} muted preload="auto" onLoadedMetadata={(e) => { setD(e.currentTarget.duration); e.currentTarget.currentTime = e.currentTarget.duration * 0.1; setT(e.currentTarget.duration * 0.1) }} />
    <div className={s.seek}>
      <IconButton label="上一帧" onClick={() => go(t - 1 / 30)}><StepBack size={20} /></IconButton>
      <Slider label="时间" value={t} max={d || 1} step={0.01} onChange={go} />
      <IconButton label="下一帧" onClick={() => go(t + 1 / 30)}><StepForward size={20} /></IconButton>
      <span className="num">{duration(t)} / {duration(d)}</span>
    </div>
  </Dialog>
}

function CropDialog({ src, onClose, onUse }: { src: ImageBitmap; onClose(): void; onUse(c: Cover): void }) {
  const [wide, setWide] = useState(CENTER), [tall, setTall] = useState(CENTER)
  return <Dialog open title="调整取景" width={940} onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" onClick={() => onUse({ wide: render(src, 'wide', wide), tall: render(src, 'tall', tall) })}>完成</Button></>}>
    <div className={s.crops}><CropPane src={src} kind="wide" name="16:9，首页和播放页" crop={wide} set={setWide} /><CropPane src={src} kind="tall" name="4:3，个人空间等处" crop={tall} set={setTall} /></div>
  </Dialog>
}
function CropPane({ src, kind, name, crop, set }: { src: ImageBitmap; kind: 'wide' | 'tall'; name: string; crop: Crop; set(c: Crop): void }) {
  const ref = useRef<HTMLCanvasElement>(null), drag = useRef<{ x: number; y: number; c: Crop } | null>(null)
  const H = 330, W = Math.round(H * RATIO[kind]), r = cropRect(src.width, src.height, RATIO[kind], crop)
  useEffect(() => { ref.current!.getContext('2d')!.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, W * 2, H * 2) })
  // 夹到边界后的中心，避免拖出去再拖回来要空走一段
  const fit = (c: Crop) => { const q = cropRect(src.width, src.height, RATIO[kind], c); set({ zoom: c.zoom, cx: (q.x + q.w / 2) / src.width, cy: (q.y + q.h / 2) / src.height }) }
  const move = (dx: number, dy: number, c = crop) => fit({ ...c, cx: c.cx - (dx * r.w) / src.width, cy: c.cy - (dy * r.h) / src.height })
  return <figure className={s.crop} style={{ flex: RATIO[kind] }}>
    <canvas ref={ref} width={W * 2} height={H * 2} tabIndex={0} aria-label={`${name}，拖动或用方向键移动`} style={{ aspectRatio: RATIO[kind] }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, c: crop } }}
      onPointerMove={(e) => { const d = drag.current; if (!d) return; const b = e.currentTarget.getBoundingClientRect(); move((e.clientX - d.x) / b.width, (e.clientY - d.y) / b.height, d.c) }}
      onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
      onWheel={(e) => fit({ ...crop, zoom: Math.min(4, Math.max(1, crop.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))) })}
      onKeyDown={(e) => { const m = { ArrowLeft: [0.02, 0], ArrowRight: [-0.02, 0], ArrowUp: [0, 0.02], ArrowDown: [0, -0.02] }[e.key]; if (m) { e.preventDefault(); move(m[0], m[1]) } }} />
    <figcaption><span>{name}</span><Slider label={name + ' 缩放'} value={crop.zoom} min={1} max={4} onChange={(zoom) => fit({ ...crop, zoom })} /></figcaption>
  </figure>
}
