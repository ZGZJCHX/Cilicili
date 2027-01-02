import { cssZoom } from '@/lib/settings'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Image as ImageIcon, Smile, X } from 'lucide-react'
import { img } from '@/lib/format'
import { Button, IconButton, POPUP_OUT, Skeleton, cx, popup, toast, usePresence } from '@/ui'
import { sendImage, sendText, useChat } from './chat'
import { useEmotes } from './Rich'
import s from './messages.module.css'

function EmotePanel({ anchor, leave, onPick, onClose }: { anchor: HTMLElement; leave: boolean; onPick(t: string): void; onClose(): void }) {
  const packs = useEmotes()?.packs, [id, set] = useState<number>()
  const p = packs?.find((x) => x.id === id) ?? packs?.[0], r = anchor.closest(`.${s.box}`)!.getBoundingClientRect(), b = anchor.getBoundingClientRect(), z = cssZoom()
  useEffect(() => { if (leave) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [leave])
  return createPortal(<div className={s.away} style={leave ? { pointerEvents: 'none' } : undefined} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <div role={leave ? undefined : 'dialog'} aria-label="表情" inert={leave} data-leave={leave || undefined} className={cx('float', popup, s.emotes)} style={{ transformOrigin: `${(b.x + b.width / 2 - r.left) / z}px 100%`, left: r.left / z, width: r.width / z, bottom: (innerHeight - r.top) / z + 8 }}>
      <div className={s.egrid} data-big={p?.meta.size === 2 || undefined} data-text={p?.type === 4 || undefined}>{p ? p.emote.map((e) => <button type="button" key={e.id} title={e.text} onClick={() => onPick(e.text)}>{p.type === 4 ? e.text : <img src={img(e.url, 48, 48)} alt={e.text} loading="lazy" />}</button>) : Array.from({ length: 40 }, (_, i) => <Skeleton key={i} w={32} h={32} style={{ borderRadius: 'var(--r-xs)' }} />)}</div>
      <div className={s.packs}>{packs?.map((x) => <button type="button" key={x.id} title={x.text} aria-label={x.text} aria-pressed={x === p} onClick={() => set(x.id)}><img src={img(x.url, 24, 24)} alt="" /></button>)}</div>
    </div></div>, document.body)
}

export function Composer({ k, name, autoFocus }: { k: string; name: string; autoFocus?: boolean }) {
  const [text, setText] = useState(() => useChat.getState().drafts[k] ?? '')
  const [pics, setPics] = useState<{ file: File; url: string }[]>([])
  const [panel, setPanel] = useState<HTMLElement | null>(null)
  const [show, leave] = usePresence(!!panel, POPUP_OUT), from = useRef(panel); if (panel) from.current = panel
  const ta = useRef<HTMLTextAreaElement>(null), file = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => { const e = ta.current!; e.style.height = '0'; e.style.height = Math.min(144, Math.max(24, e.scrollHeight)) + 'px' }, [text])
  useEffect(() => { if (autoFocus) ta.current?.focus({ preventScroll: true }) }, [])
  const change = (t: string) => { setText(t); useChat.setState((x) => ({ drafts: { ...x.drafts, [k]: t } })) }
  const addFiles = (l: Iterable<File>) => {
    const ok = [...l].filter((f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.type))
    if (!ok.length) return toast('只能发 PNG、JPG、GIF、WebP 图片', { bad: true })
    if (ok.some((f) => f.size > 20 * 2 ** 20)) return toast('图片不能超过 20 MB', { bad: true })
    setPics((p) => [...p, ...ok.map((f) => ({ file: f, url: URL.createObjectURL(f) }))].slice(0, 9))
    ta.current?.focus()
  }
  const drop = (i: number) => setPics((p) => p.filter((x, n) => { if (n === i) URL.revokeObjectURL(x.url); return n !== i }))
  const send = () => {
    const t = text.trim()
    if (!t && !pics.length) return
    if (t.length > 500) return
    void (async () => {
      for (const p of pics) { await sendImage(k, p.file); URL.revokeObjectURL(p.url) } // 按顺序：先图后字
      if (t) sendText(k, t)
      dispatchEvent(new Event('messages:sent'))
    })()
    setPics([]); change(''); ta.current?.focus()
  }
  const insert = (t: string) => { const e = ta.current!, a = e.selectionStart, next = text.slice(0, a) + t + text.slice(e.selectionEnd); change(next); requestAnimationFrame(() => { e.focus(); e.setSelectionRange(a + t.length, a + t.length) }) }
  const n = text.trim().length
  return <div className={s.composer} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); addFiles(e.dataTransfer.files) } }}>
    <div className={s.box} onPointerDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); ta.current?.focus() } }}>
      {pics.length > 0 && <div className={s.strip}>{pics.map((p, i) => <span key={p.url}><img src={p.url} alt="" /><button type="button" aria-label="移除图片" onClick={() => drop(i)}><X size={12} /></button></span>)}</div>}
      <div className={s.type}><textarea ref={ta} value={text} rows={1} aria-label={`发私信给 ${name}`} placeholder="发消息" onChange={(e) => change(e.target.value)}
        onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); addFiles(f) } }}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
      <div className={s.tools}>
        <IconButton small label="表情" on={!!panel} onClick={(e) => setPanel(panel ? null : e.currentTarget)}><Smile size={20} /></IconButton>
        <IconButton small label="图片" onClick={() => file.current!.click()}><ImageIcon size={20} /></IconButton>
        <input ref={file} type="file" hidden multiple accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => { if (e.target.files?.length) addFiles(e.target.files); e.target.value = '' }} />
        {n > 400 && <small className={cx('num', n > 500 && s.over)}>{n}/500</small>}
        <Button small kind={n || pics.length ? 'primary' : 'default'} disabled={(!n && !pics.length) || n > 500} onClick={send}>发送</Button>
      </div></div>
    </div>
    {show && <EmotePanel anchor={from.current!} leave={leave} onPick={insert} onClose={() => setPanel(null)} />}
  </div>
}
