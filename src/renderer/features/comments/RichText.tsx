import { memo, useMemo } from 'react'
import { tokenize } from './parse'
import type { Content } from './types'
import { openLink } from '@/lib/link'
import { nav } from '@/lib/nav'
import { img } from '@/lib/format'
import { cx } from '@/ui'
import s from './RichText.module.css'

export type RichContent = Content
/** 评论正文：表情、@、链接、BV 号、时间戳。给了 onSeek 时间戳才可点。外层决定字号和折叠。 */
export const RichText = memo(function RichText({ content, onSeek }: { content: RichContent; onSeek?(sec: number, p?: number): void }) {
  const tokens = useMemo(() => tokenize(content), [content])
  const solo = tokens.every((k) => k.t === 'emote' || (k.t === 'text' && !k.v.trim())) // 只发表情时才放大，夹在字里的收小，不把行距撑乱
  return <>{tokens.map((k, i) => {
    switch (k.t) {
      case 'text': return k.v
      case 'emote': return <img key={i} className={k.big ? cx(s.big, !solo && s.inline) : s.emote} src={img(k.url, k.big ? 50 : 22)} alt={k.v} title={k.v.slice(1, -1)} loading="lazy" />
      case 'at': return <a key={i} role="link" tabIndex={0} onClick={() => nav.go('space', { mid: k.mid })} onKeyDown={(e) => e.key === 'Enter' && nav.go('space', { mid: k.mid })}>{k.v}</a>
      case 'link': return <a key={i} role="link" tabIndex={0} title={k.url} onClick={() => openLink(k.url)} onKeyDown={(e) => e.key === 'Enter' && openLink(k.url)}>{k.v}</a>
      case 'time': return onSeek ? <a key={i} role="button" tabIndex={0} className="num" onClick={() => onSeek(k.sec, k.p)} onKeyDown={(e) => e.key === 'Enter' && onSeek(k.sec, k.p)}>{k.v}</a> : k.v
    }
  })}</>
})
