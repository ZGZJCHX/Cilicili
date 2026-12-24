import type { ReactNode } from 'react'
import { AlertCircle, Copy, Download, Play, RotateCw, Trash2, Undo2 } from 'lucide-react'
import { count, duration } from '@/lib/format'
import { av2bv } from '@/lib/bvid'
import { openLink } from '@/lib/link'
import { nav } from '@/lib/nav'
import { openImages } from '@/features/viewer'
import { Avatar, Button, IconButton, Img, Spinner, openMenu, toast, type MenuItem } from '@/ui'
import { body, richText, type Json } from './content'
import { dropMsg, recall, resend, useChat, type LocalMsg } from './chat'
import { Rich } from './Rich'
import s from './messages.module.css'

const Card = ({ cover, title, sub, onClick, len }: { cover?: string; title: string; sub?: ReactNode; onClick?(): void; len?: string }) =>
  <button type="button" className={s.card} onClick={onClick} disabled={!onClick}>{cover && <span className={s.cover}><Img src={cover} w={260} h={146} />{len && <i className="num">{len}</i>}</span>}<b className="clamp2">{title || '内容已失效'}</b>{sub && <small className="clamp1">{sub}</small>}</button>
const links = (b: Json) => [['jump_text', 'jump_uri'], ['jump_text_2', 'jump_uri_2'], ['jump_text_3', 'jump_uri_3']].filter(([t, u]) => b[t] && b[u]).map(([t, u]) => ({ text: b[t] as string, uri: b[u] as string }))

/** 返回内容和是否需要气泡底色 */
function content(m: LocalMsg, b: Json, images: string[]): [ReactNode, boolean] {
  const go = (u?: string) => (u ? () => void openLink(u) : undefined)
  switch (m.msg_type) {
    case 1: return [<Rich text={String(b.content ?? '')} />, true]
    case 2: case 6: {
      const w = b.width || 240, h = b.height || 180, k = Math.min(1, (m.msg_type === 6 ? 120 : 220) / w, 280 / h)
      const bw = Math.max(48, w * k), bh = Math.max(48, h * k), side = Math.min(bw, bh)
      // 贴纸和小图圆角收小：不到 60 用角标档，不到 120 或贴纸用小封面档
      return [<button type="button" aria-label="查看图片" className={s.pic} data-small={side < 60 ? 'tiny' : side < 120 || m.msg_type === 6 ? '' : undefined} style={{ width: bw, height: bh }} onClick={() => openImages(images, Math.max(0, images.indexOf(b.url)))}>{/^blob:/.test(b.url) ? <img src={b.url} alt="" /> : <Img src={b.url} w={Math.round(w * k)} h={Math.round(h * k)} />}</button>, false]
    }
    case 7: { const v = Number(b.source) === 5; return [<Card cover={b.thumb} title={b.title} sub={b.author || b.headline} onClick={v ? () => nav.go('video', { bvid: b.bvid || av2bv(b.id) }) : Number(b.source) === 6 ? () => nav.go('article', { cvid: Number(b.id) }) : go(b.url)} />, false] }
    case 10: return [<div className={s.notice}><b>{b.title}</b>{b.text && <p><Rich text={String(b.text)} /></p>}{!!b.modules?.length && <dl>{b.modules.map((x: any, i: number) => <div key={i}><dt>{x.title}</dt><dd>{x.detail}</dd></div>)}</dl>}{links(b).length > 0 && <div className={s.jumps}>{links(b).map((l) => <Button small key={l.uri} onClick={go(l.uri)}>{l.text}</Button>)}</div>}</div>, true]
    case 11: return [<><Card cover={b.cover} title={b.title} len={b.times ? duration(b.times) : ''} sub={<span className="num"><Play size={11} fill="currentColor" /> {count(b.view)}　弹幕 {count(b.danmaku)}</span>} onClick={b.bvid || b.rid ? () => nav.go('video', { bvid: b.bvid || av2bv(b.rid) }) : undefined} />{b.attach_msg?.content && <div className={s.attach}><Rich text={b.attach_msg.content} /></div>}</>, false]
    case 12: return [<Card cover={b.image_urls?.[0]} title={b.title} sub={b.summary} onClick={() => nav.go('article', { cvid: Number(b.rid) })} />, false]
    case 13: return [<Card cover={b.pic_url} title={b.title || '查看图片'} onClick={b.jump_url ? go(b.jump_url) : b.pic_url ? () => openImages([b.pic_url]) : undefined} />, false]
    case 14: return [<Card cover={b.cover} title={b.title} sub={b.source} onClick={go(b.url)} />, false]
    case 53: return [<Rich text={richText(b)} />, true]
    default: return [<span className={s.faint}>暂不支持显示这类消息</span>, true]
  }
}

export function Bubble({ m, k, mine, face, name, showName, head, images }: { m: LocalMsg; k: string; mine: boolean; face?: string; name: string; showName: boolean; /** 一组里的第一条：显示对方头像，气泡靠说话人的那个角收小 */ head: boolean; images: string[] }) {
  const b = body(m), [node, fill] = content(m, b, images)
  const text = m.msg_type === 1 ? String(b.content ?? '') : m.msg_type === 53 ? richText(b) : ''
  const pic = (m.msg_type === 2 || m.msg_type === 6) && !/^blob:/.test(b.url)
  const menu = (e: React.MouseEvent) => {
    const sel = String(getSelection() ?? '')
    const items: MenuItem[] = [
      ...(text || sel ? [{ label: sel ? '复制选中文字' : '复制', icon: <Copy size={16} />, onClick: () => void window.bili.clipboard.writeText(sel || text).then(() => toast('已复制')) }] : []),
      ...(pic ? [{ label: '复制图片', icon: <Copy size={16} />, onClick: () => void window.bili.clipboard.writeImage(b.url).then((ok) => toast(ok ? '已复制' : '没能复制这张图', { bad: !ok })) }, { label: '另存为', icon: <Download size={16} />, onClick: () => void window.bili.saveAs(b.url, `私信图片.${b.imageType || 'jpg'}`) }] : []),
      // 服务器只允许撤回两分钟内的
      ...(mine && !m.state && Date.now() / 1000 - m.timestamp < 120 ? [{ label: '撤回', icon: <Undo2 size={16} />, onClick: () => void recall(k, m) }] : []),
      ...(m.state === 'failed' ? [{ label: '删除', icon: <Trash2 size={16} />, danger: true, onClick: () => dropMsg(k, m.msg_key) }] : []),
    ]
    if (items.length) { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, items) }
  }
  return <div className={s.msg} data-mine={mine || undefined} data-head={head || undefined}>
    {!mine && <span className={s.face}>{head && <Avatar src={face} size={32} mid={useChat.getState().sessions[k]?.system_msg_type ? undefined : m.sender_uid} name={name} />}</span>}
    <div className={s.col}>
      {head && showName && !mine && <small className={s.who}>{name}</small>}
      <div className={s.line} onContextMenu={menu}><div className={fill ? s.bubble + ' selectable' : undefined}>{node}</div>
        {m.state === 'sending' && <Spinner size={15} />}
        {m.state === 'failed' && <IconButton small label="重新发送" className={s.bad} onClick={() => resend(k, m.msg_key)}><RotateCw size={15} /></IconButton>}
      </div>
      {m.state === 'failed' && <small className={s.fail}><AlertCircle size={13} />没发出去：{m.error}</small>}
      {m.msg_source >= 8 && m.msg_source <= 11 && <small className={s.who}>自动回复</small>}
    </div>
  </div>
}
