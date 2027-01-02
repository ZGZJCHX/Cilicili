import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AtSign, Clock, ImagePlus, Smile, X } from 'lucide-react'
import { A, api } from '@/lib/api'
import { count, img } from '@/lib/format'
import { cssZoom } from '@/lib/settings'
import { Avatar, Button, Fold, IconButton, POPUP_OUT, Spinner, cx, popup, toast, toastError, usePresence } from '@/ui'
import { uploadPicture } from './store'
import type { Picture } from './types'
import s from './Editor.module.css'

/** 评论输入框，创作中心回复也用它。onSend 抛错时保留内容。draftKey 区分草稿（默认用 placeholder）。 */
export interface EditorProps { placeholder?: string; autoFocus?: boolean; allowImages?: boolean; draftKey?: string; onSend(d: { text: string; pictures: Picture[]; atMap: Record<string, number> }): Promise<void>; onCancel?(): void }

interface Pic { id: number; url: string; done?: Picture }
interface Saved { text: string; pics: Pic[]; at: Record<string, number> }
/** 草稿在本次运行里保留 */
const drafts = new Map<string, Saved>()
let pid = 0
const MAX = 1000

export function Editor({ placeholder = '发一条友善的评论', autoFocus, allowImages = true, draftKey, onSend, onCancel }: EditorProps) {
  const key = draftKey ?? placeholder
  const [text, setText] = useState(() => drafts.get(key)?.text ?? '')
  const [pics, setPics] = useState<Pic[]>(() => drafts.get(key)?.pics.filter((p) => p.done) ?? [])
  const at = useRef<Record<string, number>>({ ...drafts.get(key)?.at })
  const [busy, setBusy] = useState(false)
  const [panel, setPanel] = useState(false)
  const [query, setQuery] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  const box = useRef<HTMLDivElement>(null), ta = useRef<HTMLTextAreaElement>(null), file = useRef<HTMLInputElement>(null)

  useEffect(() => { if (text || pics.length) drafts.set(key, { text, pics, at: at.current }); else drafts.delete(key) }, [text, pics, key])
  useEffect(() => { if (autoFocus) { const t = ta.current!; t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length); box.current!.scrollIntoView({ block: 'nearest' }) } }, [])
  useEffect(() => {
    if (!panel) return
    const down = (e: PointerEvent) => { if (!box.current!.contains(e.target as Node)) setPanel(false) }
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setPanel(false); ta.current?.focus() } }
    addEventListener('pointerdown', down, true); addEventListener('keydown', k, true)
    return () => { removeEventListener('pointerdown', down, true); removeEventListener('keydown', k, true) }
  }, [panel])

  const [emotes, emotesOut] = usePresence(panel, POPUP_OUT), [ats, atsOut] = usePresence(query !== null, POPUP_OUT), asked = useRef('')
  if (query !== null) asked.current = query
  const uploading = pics.some((p) => !p.done)
  const empty = !text.trim() && !pics.length
  const open = focused || !empty || panel || !!onCancel

  function insert(str: string, replaceBack = 0) {
    const t = ta.current!, a = t.selectionStart - replaceBack, b = t.selectionEnd
    const next = text.slice(0, a) + str + text.slice(b)
    setText(next.slice(0, MAX))
    requestAnimationFrame(() => { t.focus({ preventScroll: true }); t.setSelectionRange(a + str.length, a + str.length); mention() })
  }
  /** 光标前是不是正在打 @ */
  function mention() {
    const t = ta.current
    if (!t) return
    const m = /@([^\s@[\]]{0,20})$/.exec(t.value.slice(0, t.selectionStart))
    setQuery(m && t.selectionStart === t.selectionEnd ? m[1] : null)
  }
  async function addFiles(files: File[]) {
    const list = files.filter((f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.type))
    if (!list.length) return
    const room = 9 - pics.length
    if (list.length > room) toast('最多带 9 张图')
    for (const f of list.slice(0, room)) {
      const id = ++pid, url = URL.createObjectURL(f)
      setPics((x) => [...x, { id, url }])
      uploadPicture(f, f.name || 'image.png').then(
        (done) => setPics((x) => x.map((p) => (p.id === id ? { ...p, done } : p))),
        (e) => { setPics((x) => x.filter((p) => p.id !== id)); toastError(e) },
      )
    }
  }
  async function submit() {
    if (busy) return
    // 按钮不灰死：点了说缺什么
    if (empty) return ta.current?.focus()
    if (uploading) return void toast('图片还在上传，传完再发')
    setBusy(true)
    const atMap = Object.fromEntries(Object.entries(at.current).filter(([n]) => text.includes('@' + n)))
    try {
      await onSend({ text: text.trim(), pictures: pics.map((p) => p.done!), atMap })
      drafts.delete(key); setText(''); setPics([]); at.current = {}; setPanel(false); ta.current?.blur()
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }

  const menu = useRef<{ key(e: React.KeyboardEvent): boolean } | null>(null)
  return <div ref={box} className={s.editor} data-open={open || undefined}
    onFocus={() => setFocused(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setFocused(false); setQuery(null) } }}>
    <div className={s.field}>
      <textarea ref={ta} data-autofocus={autoFocus ? '' : undefined} value={text} placeholder={placeholder} aria-label={placeholder} maxLength={MAX} rows={1} disabled={busy}
        onChange={(e) => { setText(e.target.value); mention() }}
        onClick={mention}
        onKeyUp={(e) => { if (e.key.startsWith('Arrow') && query === null) mention() }}
        onPaste={(e) => { const f = [...e.clipboardData.files]; if (allowImages && f.length) { e.preventDefault(); addFiles(f) } }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); return }
          if (query !== null && menu.current?.key(e)) return
          if (e.key === 'Escape' && onCancel) { e.stopPropagation(); onCancel() }
        }} />
      {pics.length > 0 && <div className={s.pics}>{pics.map((p) => <div key={p.id} className={s.pic}><img src={p.url} alt="待发送的图片" />{!p.done && <span><Spinner size={18} /></span>}<button type="button" aria-label="移除图片" onClick={() => setPics((x) => x.filter((q) => q.id !== p.id))}><X size={12} /></button></div>)}</div>}
      {ats && <Mentions q={query ?? asked.current} leave={atsOut} ctl={menu} onClose={() => setQuery(null)} onPick={(name, mid) => { at.current[name] = mid; const n = asked.current.length + 1; setQuery(null); insert(`@${name} `, n) }} />}
    </div>
    <Fold open={open}><div className={s.bar}>
      <IconButton label="表情" on={panel} onMouseDown={(e) => e.preventDefault()} onClick={() => setPanel(!panel)}><Smile size={20} /></IconButton>
      <IconButton label="提到某人" onMouseDown={(e) => e.preventDefault()} onClick={() => insert('@')}><AtSign size={20} /></IconButton>
      {allowImages && <>
        <IconButton label="添加图片" disabled={pics.length >= 9} onClick={() => file.current!.click()}><ImagePlus size={20} /></IconButton>
        <input ref={file} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden onChange={(e) => { addFiles([...e.target.files!]); e.target.value = '' }} />
      </>}
      <span className={s.grow} />
      <span className={cx(s.hint, 'num')} data-near={text.length > MAX - 200 || undefined}>{text.length > MAX - 200 ? `${text.length} / ${MAX}` : 'Ctrl+Enter 发送'}</span>
      {onCancel && <Button small kind="ghost" onClick={onCancel}>取消</Button>}
      <Button small kind="primary" busy={busy} onClick={submit}>发送</Button>
    </div></Fold>
    {emotes && <Emotes leave={emotesOut} onPick={(t) => insert(t)} />}
  </div>
}

/** 弹出层：下面放不下就朝上开 */
function Pop({ className, leave, children }: { className: string; leave: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [up, setUp] = useState(false)
  useLayoutEffect(() => { const h = ref.current!.offsetHeight * cssZoom(), p = ref.current!.offsetParent!.getBoundingClientRect(); setUp(p.bottom + 6 + h > innerHeight - 8 && p.top > h + 60) }, [])
  return <div ref={ref} className={cx('float', popup, s.pop, className)} data-up={up || undefined} data-leave={leave || undefined} inert={leave}>{children}</div>
}

interface Packs { packages: { id: number; text: string; url: string; type: number; meta?: { size?: number }; emote: { id: number; text: string; url: string; meta?: { size?: number; alias?: string } }[] | null }[] }
type Em = { id: number; text: string; url: string; meta?: { size?: number; alias?: string } }
let lastPack = 0
/** 最近用过的表情，存在本机。打开面板时取一次，点选过程中不重排 */
const RECENT = 'reply-emotes-recent', recentId = -1
let recent: Em[] | null = null
const loadRecent = async () => { recent ??= (await window.bili.store.get<Em[]>(RECENT).catch(() => null)) ?? []; return recent }
const used = (e: Em) => { recent = [{ id: e.id, text: e.text, url: e.url, meta: { alias: e.meta?.alias, size: e.meta?.size } }, ...(recent ?? []).filter((x) => x.text !== e.text)].slice(0, 40); void window.bili.store.set(RECENT, recent) }
function Emotes({ onPick, leave }: { leave: boolean; onPick(text: string): void }) {
  const q = useQuery({ queryKey: ['reply-emotes'], queryFn: () => api.get<Packs>(A + '/x/emote/user/panel/web', { business: 'reply' }), staleTime: 30 * 60e3 })
  const [id, setId] = useState(lastPack), [mine, setMine] = useState<Em[]>(recent ?? [])
  useEffect(() => { let on = true; void loadRecent().then((l) => { if (on) setMine(l) }); return () => { on = false } }, [])
  const own = q.data?.packages.filter((p) => p.emote?.length) ?? []
  const packs: Packs['packages'] = own.length && mine.length ? [{ id: recentId, text: '最近用过', url: '', type: 0, emote: mine }, ...own] : own
  const cur = packs.find((p) => p.id === id) ?? own[0]
  return <Pop leave={leave} className={s.emotes}>
    {!cur ? <div className={s.note}>{q.error ? <>表情没能加载<Button small onClick={() => q.refetch()}>重试</Button></> : <Spinner />}</div> : <>
      <div className={s.grid} data-kind={cur.type === 4 ? 'text' : cur.meta?.size === 2 ? 'big' : 'small'} onMouseDown={(e) => e.preventDefault()}>
        {cur.emote!.map((e) => <button type="button" key={e.id} title={e.meta?.alias ?? e.text.replace(/^\[|\]$/g, '')} onClick={() => { onPick(e.text); if (cur.type !== 4) used(e) }}>{cur.type === 4 ? e.text : <img src={img(e.url, cur.meta?.size === 2 ? 56 : 30)} alt={e.text} loading="lazy" />}</button>)}
      </div>
      <div className={s.packs} role="tablist" onMouseDown={(e) => e.preventDefault()}>{packs.map((p) => <button type="button" key={p.id} role="tab" aria-selected={p.id === cur.id} title={p.text} onClick={() => { lastPack = p.id; setId(p.id) }}>{p.id === recentId ? <Clock size={20} aria-label="最近用过" /> : p.type === 4 ? p.text : <img src={img(p.url, 24)} alt={p.text} />}</button>)}</div>
    </>}
  </Pop>
}

interface AtData { groups?: { group_name: string; items?: { mid: number | string; name: string; face: string; fan?: number }[] }[] }
function Mentions({ q, onPick, onClose, ctl, leave }: { q: string; leave: boolean; onPick(name: string, mid: number): void; onClose(): void; ctl: React.RefObject<{ key(e: React.KeyboardEvent): boolean } | null> }) {
  const [kw, setKw] = useState(q)
  useEffect(() => { const t = setTimeout(() => setKw(q), 300); return () => clearTimeout(t) }, [q])
  const res = useQuery({ queryKey: ['reply-at', kw], queryFn: () => api.get<AtData>(A + '/x/v2/reply/at', { keyword: kw }), placeholderData: (p) => p })
  const groups = (res.data?.groups ?? []).filter((g) => g.items?.length)
  const flat = groups.flatMap((g) => g.items!)
  const [i, setI] = useState(0)
  useEffect(() => setI(0), [kw])
  ctl.current = { key(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return true }
    if (!flat.length) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = (i + (e.key === 'ArrowDown' ? 1 : flat.length - 1)) % flat.length; setI(n); document.getElementById('at-' + flat[n].mid)?.scrollIntoView({ block: 'nearest' }); return true }
    if ((e.key === 'Enter' || e.key === 'Tab') && flat[i]) { e.preventDefault(); onPick(flat[i].name, Number(flat[i].mid)); return true }
    return false
  } }
  return <Pop leave={leave} className={s.at}>
    {!flat.length ? <div className={s.note}>{res.isFetching ? <Spinner size={18} /> : res.error ? '没能搜索用户' : '没有找到这个用户'}</div> :
      <div role="listbox" onMouseDown={(e) => e.preventDefault()}>{groups.map((g) => <div key={g.group_name}><h4>{g.group_name}</h4>{g.items!.map((u) => <button type="button" role="option" id={'at-' + u.mid} key={u.mid} aria-selected={flat[i] === u} onClick={() => onPick(u.name, Number(u.mid))}><Avatar src={u.face} size={28} /><span className="clamp1">{u.name}</span>{u.fan !== undefined && <small className="num">{count(u.fan)} 粉丝</small>}</button>)}</div>)}</div>}
  </Pop>
}
