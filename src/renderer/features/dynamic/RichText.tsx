import { Fragment } from 'react'
import { ChartBar, Gift, Image as ImageIcon, Link2, SquarePlay } from 'lucide-react'
import { img } from '@/lib/format'
import { nav } from '@/lib/nav'
import { openLink } from '@/lib/link'
import { openImages } from '@/features/viewer'
import { cleanNodes, https, shortType, type RichNode } from './model'
import s from './dynamic.module.css'

const Link = ({ onClick, children, mark }: { onClick(): void; children: React.ReactNode; mark?: boolean }) =>
  <a className={mark ? s.mark : undefined} tabIndex={0} role="link" onClick={(e) => { e.preventDefault(); e.stopPropagation(); onClick() }} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); onClick() } }}>{children}</a>

export function RichNodeView({ n }: { n: RichNode }) {
  const t = shortType(n.type), url = https(n.jump_url)
  if (t === 'EMOJI' && n.emoji) return <img className={n.emoji.size === 2 ? s.bigEmoji : s.emoji} src={img(n.emoji.icon_url)} alt={n.text} title={n.text} loading="lazy" />
  if (t === 'AT' && n.rid) return <Link onClick={() => nav.go('space', { mid: Number(n.rid) })}>{n.text}</Link>
  if (t === 'VIEW_PICTURE' && n.pics?.length) return <Link onClick={() => openImages(n.pics!.map((p: any) => https(p.src ?? p.url)))}><ImageIcon size={16} />{n.text}</Link>
  if (t === 'BV' && n.rid) return <Link onClick={() => nav.go('video', { bvid: n.rid! })}><SquarePlay size={16} />{n.text}</Link>
  if (url) {
    const icon = t === 'LOTTERY' ? <Gift size={16} /> : t === 'VOTE' ? <ChartBar size={16} /> : t === 'WEB' ? <Link2 size={16} /> : null
    return <Link mark={t === 'LOTTERY'} onClick={() => void openLink(url)}>{icon}{n.text}</Link>
  }
  return <>{n.text}</>
}
/** 动态正文。父元素要保留换行（.text 类） */
export function RichText({ nodes, fallback }: { nodes?: RichNode[] | null; fallback?: string }) {
  if (!nodes?.length) return <>{fallback?.trimEnd()}</>
  // 结尾的空行去掉，免得和下面的图隔出一大块
  const list = cleanNodes(nodes), last = list[list.length - 1]
  if (last && shortType(last.type) === 'TEXT') list[list.length - 1] = { ...last, text: last.text.trimEnd() }
  return <>{list.map((n, i) => <Fragment key={i}><RichNodeView n={n} /></Fragment>)}</>
}
