/** 视频截帧和封面裁剪，全在本地完成 */
import { cropRect, type Crop } from './payload'

const wait = (el: HTMLElement, ok: string, ms = 12000) => new Promise<void>((res, rej) => {
  const done = (f: () => void) => { clearTimeout(t); el.removeEventListener(ok, good); el.removeEventListener('error', bad); f() }
  const good = () => done(res), bad = () => done(() => rej(new Error('这个视频格式在这里放不了，请上传一张封面图')))
  const t = setTimeout(() => done(() => rej(new Error('读取视频画面超时，请上传一张封面图'))), ms)
  el.addEventListener(ok, good); el.addEventListener('error', bad)
})
export interface Frame { at: number; url: string }
/** 均匀取 n 帧小图。signal 中止后立即停手 */
export async function sampleFrames(file: File, n: number, signal: AbortSignal, onFrame: (f: Frame) => void) {
  await withVideo(file, async (v) => {
    const c = document.createElement('canvas'); c.width = 320; c.height = Math.round((320 * v.videoHeight) / v.videoWidth)
    const g = c.getContext('2d')!
    for (let i = 0; i < n && !signal.aborted; i++) {
      const at = v.duration * ((i + 0.5) / n)
      await seek(v, at); g.drawImage(v, 0, 0, c.width, c.height)
      if (!signal.aborted) onFrame({ at, url: c.toDataURL('image/jpeg', 0.8) })
    }
  })
}
export async function grabFrame(file: File, at: number): Promise<ImageBitmap> {
  return withVideo(file, async (v) => { await seek(v, at); return createImageBitmap(v) })
}
async function withVideo<T>(file: File, fn: (v: HTMLVideoElement) => Promise<T>): Promise<T> {
  const v = document.createElement('video'), url = URL.createObjectURL(file)
  v.muted = true; v.preload = 'auto'
  try {
    const ready = wait(v, 'loadeddata'); v.src = url; await ready
    if (!v.videoWidth || !Number.isFinite(v.duration)) throw new Error('这个视频截不了画面，请上传一张封面图')
    return await fn(v)
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url) }
}
async function seek(v: HTMLVideoElement, at: number) { const p = wait(v, 'seeked'); v.currentTime = Math.min(at, Math.max(0, v.duration - 0.05)); await p }

export const RATIO = { wide: 16 / 9, tall: 4 / 3 }
export const CENTER: Crop = { zoom: 1, cx: 0.5, cy: 0.5 }
const OUT = { wide: [960, 1920], tall: [960, 1440] } as const
export function render(src: ImageBitmap, kind: 'wide' | 'tall', crop: Crop): string {
  const r = cropRect(src.width, src.height, RATIO[kind], crop), w = Math.round(Math.min(OUT[kind][1], Math.max(OUT[kind][0], r.w)))
  const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w / RATIO[kind])
  const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.92)
}
export async function openImage(f: Blob): Promise<ImageBitmap> {
  const b = await createImageBitmap(f).catch(() => { throw new Error('这张图片打不开，换 JPG 或 PNG 试试') })
  if (b.width < 960 || b.height < 540) throw new Error(`图片太小（${b.width}×${b.height}），封面至少要 960×540`)
  return b
}
