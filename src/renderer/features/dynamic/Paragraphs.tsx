/** opus 图文与专栏的正文排版。web-dynamic 和 article/view 两种节点格式都认。 */
import { createElement, type CSSProperties, type ReactNode } from 'react'
import { openImages } from '@/features/viewer'
import { img } from '@/lib/format'
import { openLink } from '@/lib/link'
import { RichNodeView } from './RichText'
import { https, shortType } from './model'
import s from './dynamic.module.css'

export interface Heading { id: string; level: number; text: string }
const nodesOf = (t: any): any[] => t?.nodes ?? []
const plainOf = (nodes: any[]) => nodes.map((n) => n.word?.words ?? n.rich?.text ?? n.link?.show_text ?? '').join('')
const headingNodes = (p: any) => (p.heading ? p.heading.nodes ?? nodesOf(p.heading.text) : p.para_type === 9 || p.format?.heading_type ? nodesOf(p.text) : null)
export function headingsOf(paras: any[], prefix: string): Heading[] {
  return paras.flatMap((p, i) => { const n = headingNodes(p); const text = n ? plainOf(n).trim() : ''; return text ? [{ id: `${prefix}-h${i}`, level: Math.min(3, p.heading?.level ?? p.format?.heading_type ?? 1), text }] : [] })
}
export function picsOf(paras: any[]): string[] {
  return paras.flatMap((p) => (p.pic?.pics ?? []).map((x: any) => https(x.url)))
}

function Node({ n }: { n: any }) {
  if (n.word) {
    const st = n.word.style ?? {}
    // 只保留作者特意用的彩色，默认的黑灰字色交给主题
    const c: string = n.word.color ?? ''
    const colored = /^#[0-9a-f]{6}$/i.test(c) && Math.max(...[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))) - Math.min(...[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))) > 60
    const style: CSSProperties = { ...(st.bold ? { fontWeight: 500, fontFamily: 'var(--font-title)' } : {}), fontStyle: st.italic ? 'italic' : undefined, textDecoration: [st.strikethrough && 'line-through', st.underline && 'underline'].filter(Boolean).join(' ') || undefined, color: colored ? c : undefined }
    return Object.values(style).some(Boolean) ? <span style={style}>{n.word.words}</span> : <>{n.word.words}</>
  }
  if (n.rich) return shortType(n.rich.type) === 'GOODS' ? null : <RichNodeView n={n.rich} />
  if (n.link) return <a onClick={() => void openLink(https(n.link.link))}>{n.link.show_text ?? n.link.link}</a>
  if (n.formula) return <code>{n.formula.latex_content}</code>
  return null
}
const Nodes = ({ nodes }: { nodes: any[] }) => <>{nodes.map((n, i) => <Node key={i} n={n} />)}</>

function LinkCard({ card }: { card: any }) {
  const c = card?.card ?? card
  if (!c || /GOODS/.test(c.link_type ?? c.type ?? c.card_type ?? '')) return null
  const o = c.ugc ?? c.common ?? c.opus ?? c.live ?? c.music ?? c.reserve ?? c.vote ?? c.match
  if (!o) return null
  const title = o.title ?? o.desc ?? '链接'
  const cover = https(o.cover)
  return <button type="button" className={s.linkCard} onClick={() => void openLink(https(o.jump_url))}>{cover && <img src={img(cover, 96, 60)} alt="" />}<span className="clamp2">{title}</span></button>
}

export function Paragraphs({ paras, idPrefix = 'p' }: { paras: any[]; idPrefix?: string }) {
  const all = picsOf(paras)
  let picAt = 0
  const figure = (p: any, key: number): ReactNode => p.pic.pics.map((x: any, j: number) => {
    const index = picAt++, url = https(x.url), w = x.width || 0
    // 竖图（手机截图之类）按高度收窄，免得一张占两屏；特别长的长图保持通栏才看得清
    const tall = w && x.height ? x.height / w : 0
    const shown = Math.round(Math.min(w, 720, tall > 1.2 && tall <= 2.4 ? 720 / tall : 720))
    return <figure key={`${key}-${j}`}>
      <button type="button" aria-label="查看大图" onClick={() => openImages(all, index)} style={w ? { width: shown, maxWidth: '100%' } : undefined}>
        <img src={img(url, w ? Math.min(w, 720) : 720)} alt={x.comment ?? ''} loading="lazy" style={w && x.height ? { aspectRatio: `${w} / ${x.height}` } : undefined} />
      </button>
      {x.comment && <figcaption>{x.comment}</figcaption>}
    </figure>
  })
  const one = (p: any, i: number): ReactNode => {
    const h = headingNodes(p)
    if (h) return createElement(`h${Math.min(3, (p.heading?.level ?? p.format?.heading_type ?? 1)) + 1}`, { key: i, id: `${idPrefix}-h${i}` }, <Nodes nodes={h} />)
    if (p.pic?.pics) return figure(p, i)
    if (p.code) return <pre key={i}><code>{p.code.content ?? plainOf(nodesOf(p.code))}</code></pre>
    if (p.list) {
      const items: any[] = p.list.items ?? p.list.children ?? []
      const Tag = (p.list.style ?? p.list.theme) === 1 ? 'ol' : 'ul'
      return <Tag key={i}>{items.map((it, j) => <li key={j} style={it.level > 1 ? { marginLeft: (it.level - 1) * 24 } : undefined}>{it.nodes ? <Nodes nodes={it.nodes} /> : (it.children ?? it.paragraphs ?? []).map(one)}</li>)}</Tag>
    }
    if (p.blockquote) return <blockquote key={i}>{p.blockquote.children?.map(one) ?? <p><Nodes nodes={nodesOf(p.blockquote.text ?? p.blockquote)} /></p>}</blockquote>
    if (p.line) return p.line.pic?.url ? <img key={i} className={s.divider} src={https(p.line.pic.url)} alt="" style={{ height: p.line.pic.height }} /> : <hr key={i} />
    if (p.link_card) return <LinkCard key={i} card={p.link_card} />
    const nodes = nodesOf(p.text)
    // 专栏接口的列表：每项单独成段，层级、序号写在 format 里
    const lf = p.format?.list_format
    if (lf) return createElement(/num|decimal|order/i.test(lf.theme ?? '') || (!lf.theme && p.para_type === 5) ? 'ol' : 'ul', { key: i, start: lf.order, style: lf.level > 1 ? { marginLeft: (lf.level - 1) * 24 } : undefined }, <li><Nodes nodes={nodes} /></li>)
    const align = p.format?.align ?? p.align
    const style: CSSProperties | undefined = align === 1 ? { textAlign: 'center' } : align === 2 ? { textAlign: 'right' } : undefined
    if (p.para_type === 4) return <blockquote key={i}><p><Nodes nodes={nodes} /></p></blockquote>
    return <p key={i} style={style}>{nodes.length ? <Nodes nodes={nodes} /> : <br />}</p>
  }
  return <div className={`${s.prose} selectable`}>{paras.map(one)}</div>
}

/** 旧版专栏只有 HTML：按白名单转成 React 节点，不用 innerHTML */
const TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'strong', 'b', 'em', 'i', 's', 'u', 'br', 'hr', 'figure', 'figcaption', 'span', 'div', 'table', 'tbody', 'thead', 'tr', 'td', 'th', 'sup', 'sub'])
export function fromHtml(html: string, prefix: string): { body: ReactNode; headings: Heading[] } {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  // 装饰分割线：不能点开，也不算进看图器
  const line = (e: Element) => /cut-off/.test(e.className) || (Number(e.getAttribute('height')) > 0 && Number(e.getAttribute('height')) <= 12)
  const pics = [...doc.querySelectorAll('img')].filter((e) => !line(e)).map((e) => https(e.getAttribute('data-src') || e.getAttribute('src') || '')).filter(Boolean)
  const headings: Heading[] = []
  let at = 0
  const walk = (n: ChildNode, key: number): ReactNode => {
    if (n.nodeType === 3) return n.textContent
    if (n.nodeType !== 1) return null
    const el = n as HTMLElement, tag = el.tagName.toLowerCase()
    if (tag === 'img') {
      const src = https(el.getAttribute('data-src') || el.getAttribute('src') || '')
      if (!src) return null
      if (line(el)) return <img key={key} src={img(src, 720)} alt="" loading="lazy" />
      const index = at++
      return <button key={key} type="button" aria-label="查看大图" onClick={() => openImages(pics, index)}><img src={img(src, 720)} alt="" loading="lazy" /></button>
    }
    if (tag === 'a') { const href = el.getAttribute('href') ?? ''; return <a key={key} onClick={() => void openLink(https(href))}>{[...el.childNodes].map(walk)}</a> }
    if (!TAGS.has(tag)) return tag === 'script' || tag === 'style' || tag === 'iframe' ? null : <span key={key}>{[...el.childNodes].map(walk)}</span>
    if (tag === 'br' || tag === 'hr') return createElement(tag, { key })
    let id: string | undefined
    if (/^h[1-4]$/.test(tag) && el.textContent?.trim()) { id = `${prefix}-h${headings.length}`; headings.push({ id, level: Math.min(3, +tag[1]), text: el.textContent.trim() }) }
    return createElement(tag === 'h1' ? 'h2' : tag, { key, id }, ...[...el.childNodes].map(walk))
  }
  const body = <div className={`${s.prose} selectable`}>{[...doc.body.childNodes].map(walk)}</div>
  return { body, headings }
}
