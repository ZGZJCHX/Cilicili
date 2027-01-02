import { Fragment, useState, type ReactNode } from 'react'
import { Music2 } from 'lucide-react'
import { nav } from '@/lib/nav'
import { openLink } from '@/lib/link'
import { player } from '@/lib/player-bus'
import { Fold, cx } from '@/ui'
import { type Tag, type View } from './data'
import s from './video.module.css'

const TOKEN = /(https?:\/\/[\w\-./?%&=#~:@!$+,;*]+)|(BV1[0-9A-Za-z]{9}|(?<![A-Za-z0-9])av\d{4,})|((?<![\d:：])(?:\d{1,2}[:：])?\d{1,2}[:：][0-5]\d(?![\d:：]))/g
/** 简介文字：链接、BV 号、时间点都可以点 */
export function rich(text: string, max: number): ReactNode[] {
  const out: ReactNode[] = []; let at = 0
  for (const m of text.matchAll(TOKEN)) {
    const [all, url, vid, time] = m
    const sec = time ? time.split(/[:：]/).reduce((a, x) => a * 60 + Number(x), 0) : 0
    if (time && sec > max) continue
    out.push(text.slice(at, m.index))
    out.push(<button key={m.index} type="button" className={s.a} onClick={() => (time ? player.seek(sec) : void openLink(url ?? vid))}>{all}</button>)
    at = m.index + all.length
  }
  out.push(text.slice(at))
  return out
}
export function Desc({ v, seconds, tags }: { v: View; seconds: number; tags: Tag[] }) {
  const [open, set] = useState(false), [over, setOver] = useState(false)
  const parts = v.desc_v2?.length ? v.desc_v2 : [{ raw_text: v.desc, type: 1, biz_id: 0 }]
  const empty = !v.desc.trim() || v.desc.trim() === '-'
  return <div className={s.desc}>
    {!empty && <><Fold open={open} lines={3} onOver={setOver} className={cx(s.descText, 'selectable')}>{parts.map((p, i) => <Fragment key={i}>{p.type === 2 ? <button type="button" className={s.a} onClick={() => nav.go('space', { mid: p.biz_id })}>@{p.raw_text.replace(/^@/, '')} </button> : rich(p.raw_text, seconds)}</Fragment>)}</Fold>
      {(over || open) && <button type="button" className={s.fold} aria-expanded={open} onClick={() => set(!open)}>{open ? '收起' : '展开简介'}</button>}</>}
    {!!tags.length && <div className={s.tags}>{tags.map((t) => <button key={t.tag_type + t.tag_id + t.tag_name} type="button" className={s.tag} onClick={() => (t.tag_type === 'bgm' && t.jump_url ? void openLink(t.jump_url) : nav.go('search', { q: t.tag_name }))}>{t.tag_type === 'bgm' && <Music2 size={14} />}{t.tag_type === 'bgm' ? <span>{t.tag_name.replace(/^发现《(.*)》$/, '$1')}</span> : '#' + t.tag_name}</button>)}</div>}
  </div>
}
