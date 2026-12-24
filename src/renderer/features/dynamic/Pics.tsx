import { useState } from 'react'
import { openImages } from '@/features/viewer'
import { img } from '@/lib/format'
import { Img, cx } from '@/ui'
import { https, isGif, isLong, picLayout, singleRatio, type Pic } from './model'
import s from './dynamic.module.css'

function Cell({ pic, urls, index, size, ratio, more }: { pic: Pic; urls: string[]; index: number; size: number; ratio?: number; more?: number }) {
  const [hover, set] = useState(false)
  const url = https(pic.url), gif = isGif(pic)
  // 动图平时只取第一帧，悬停时才放
  const still = `${url.replace(/@[^/]*$/, '')}@${size * 2}w_${Math.round((size * 2) / (ratio ?? 1))}h_1c_1s.webp`
  return <button type="button" className={cx(s.pic, isLong(pic) && s.long)} style={ratio ? { aspectRatio: ratio } : undefined} aria-label={`查看第 ${index + 1} 张图`}
    onClick={(e) => { e.stopPropagation(); openImages(urls, index) }} onPointerEnter={() => gif && set(true)} onPointerLeave={() => gif && set(false)}>
    {gif ? <img src={hover ? img(url) : still} alt="" loading="lazy" /> : <Img src={url} w={size} h={Math.round(size / (ratio ?? 1))} className={s.picImg} />}
    {(gif || isLong(pic) || pic.live_url) && <span className={s.picTag}>{gif ? '动图' : isLong(pic) ? '长图' : '实况'}</span>}
    {!!more && <span className={s.picMore}>+{more}</span>}
  </button>
}
/** 横图和多图最宽都是 520，窄卡里一起铺满，右边始终齐；竖图 320 */
export function Pics({ pics }: { pics?: Pic[] | null }) {
  if (!pics?.length) return null
  const layout = picLayout(pics.length), urls = pics.map((p) => https(p.url))
  if (layout === 'one') {
    const p = pics[0], long = isLong(p), ratio = long ? 0.75 : singleRatio(p)
    const max = Math.min(long ? 280 : ratio >= 1 ? 520 : 320, Math.max(160, p.width ?? 520))
    return <div className={cx(s.one, max < 240 && s.oneSmall)} style={{ maxWidth: max }}><Cell pic={p} urls={urls} index={0} size={max} ratio={ratio} /></div>
  }
  const shown = pics.slice(0, 9), size = layout === 'two' ? 258 : 172
  return <div className={cx(s.pics, s[layout])}>{shown.map((p, i) => <Cell key={i} pic={p} urls={urls} index={i} size={size} ratio={1} more={i === 8 ? pics.length - 9 : 0} />)}</div>
}
