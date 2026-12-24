import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AtSign, Clock, Hash, Image as ImageIcon, Smile, X } from 'lucide-react'
import { A, api } from '@/lib/api'
import { count, img } from '@/lib/format'
import { useMe } from '@/lib/me'
import { queryClient } from '@/lib/query'
import { nav } from '@/lib/nav'
import { Avatar, Button, Dialog, IconButton, SearchInput, Select, Spinner, cx, toast, toastError } from '@/ui'
import { useComposer, type Repost } from './index'
import { buildBody, move, type PicInfo } from './payload'
import s from './composer.module.css'

const REF = 'https://t.bilibili.com/'
const MAX = 9
interface Shot { key: number; file: File; url: string }
interface Topic { id: number; name: string; stat_desc?: string }
const pad = (n: number) => String(n).padStart(2, '0')
const localInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
let seq = 0

interface Draft { text: string; shots: Shot[]; topic: Topic | null; visible: 'all' | 'self'; timer: string | null; atMap: Record<string, string>; uploaded: Map<number, PicInfo> }
/** 草稿：关掉弹窗不丢。图片只留在内存里，文字另存一份，重开应用还在 */
const drafts = new Map<string, Draft>()
const SAVED = 'composer:draft'
function loadDraft(key: string): Draft {
  const d = drafts.get(key)
  if (d) return d
  let kept: Partial<Draft> = {}
  if (!key) try { kept = JSON.parse(localStorage.getItem(SAVED) ?? '{}') } catch {}
  return { text: '', topic: null, visible: 'all', timer: null, atMap: {}, ...kept, shots: [], uploaded: new Map() }
}
function saveDraft(key: string, d: Draft) {
  drafts.set(key, d)
  if (key) return
  if (d.text || d.topic) localStorage.setItem(SAVED, JSON.stringify({ text: d.text, topic: d.topic, visible: d.visible, atMap: d.atMap }))
  else localStorage.removeItem(SAVED)
}
function dropDraft(key: string) {
  drafts.get(key)?.shots.forEach((x) => URL.revokeObjectURL(x.url))
  drafts.delete(key)
  if (!key) localStorage.removeItem(SAVED)
}

async function upload(file: File): Promise<PicInfo> {
  const bytes = await file.arrayBuffer()
  const d = await api.post(A + '/x/dynamic/feed/draw/upload_bfs', undefined, { multipart: { file_up: { bytes, name: file.name || 'image.png', type: file.type || 'image/png' }, biz: 'new_dyn', category: 'daily' }, referer: REF, timeout: 120000 })
  return { img_src: d.image_url, img_width: d.image_width, img_height: d.image_height, img_size: d.img_size ?? file.size / 1024 }
}

const useEmotes = () => useQuery({ queryKey: ['emotes', 'dynamic'], staleTime: 30 * 60e3, queryFn: () => api.get(A + '/x/emote/user/panel/web', { business: 'dynamic' }) })

function EmotePanel({ onPick }: { onPick(t: string): void }) {
  const q = useEmotes()
  const [pkg, setPkg] = useState(0)
  const packs: any[] = q.data?.packages ?? []
  const p = packs[pkg]
  if (q.isLoading) return <div className={s.panel}><Spinner /></div>
  if (q.isError) return <div className={s.panel}><span>表情没能加载</span><Button small onClick={() => void q.refetch()}>重试</Button></div>
  return <div className={s.panel}>
    <div className={s.emotes} data-text={p?.type === 4 || undefined}>{p?.emote?.map((e: any) => <button type="button" key={e.id} title={e.meta?.alias ?? e.text} onClick={() => onPick(e.text)}>{p.type === 4 ? e.text : <img src={img(e.url)} alt={e.text} loading="lazy" />}</button>)}</div>
    <div className={s.packs}>{packs.map((x, i) => <button type="button" key={x.id} aria-pressed={i === pkg} title={x.text} onClick={() => setPkg(i)}><img src={img(x.url)} alt={x.text} /></button>)}</div>
  </div>
}

function TopicPanel({ onPick }: { onPick(t: Topic): void }) {
  const [kw, setKw] = useState('')
  const q = useQuery({ queryKey: ['topic-search', kw], queryFn: () => api.get('https://app.bilibili.com/x/topic/pub/search', { keywords: kw, page_num: 1, page_size: 20 }, { referer: REF }) })
  const items: Topic[] = q.data?.topic_items ?? []
  return <div className={s.panel}>
    <SearchInput autoFocus live placeholder="搜索话题" onSearch={setKw} />
    <div className={s.list}>{q.isLoading ? <Spinner /> : !items.length ? <span className={s.none}>没有找到话题</span> : items.map((t) => <button type="button" key={t.id} onClick={() => onPick(t)}><Hash size={14} /><span className="clamp1">{t.name}</span><small className="num">{t.stat_desc}</small></button>)}</div>
  </div>
}

/** @ 联想。keyword 是光标前 @ 后面打的字 */
function MentionPanel({ keyword, onPick }: { keyword: string; onPick(u: { uid: string; name: string }): void }) {
  const [kw, setKw] = useState(keyword)
  useEffect(() => { const t = setTimeout(() => setKw(keyword), 300); return () => clearTimeout(t) }, [keyword])
  const q = useQuery({ queryKey: ['mention', kw], queryFn: () => api.get(A + '/x/polymer/web-dynamic/v1/mention/search', { keyword: kw }, { referer: REF }) })
  const users: any[] = (q.data?.groups ?? []).flatMap((g: any) => g.items ?? []).slice(0, 12)
  return <div className={s.panel}>
    <div className={s.list}>{q.isLoading ? <Spinner /> : !users.length ? <span className={s.none}>没有找到这个人</span> : users.map((u) => <button type="button" key={u.uid} onClick={() => onPick(u)}><Avatar src={u.face} size={26} /><span className="clamp1">{u.name}</span><small className="num">{count(u.fans)}粉丝</small></button>)}</div>
  </div>
}

function Form({ repost, onClose, sending }: { repost?: Repost; onClose(): void; sending: { current: boolean } }) {
  const me = useMe()
  const key = repost?.id ?? ''
  const [first] = useState(() => loadDraft(key))
  const [text, setText] = useState(first.text)
  const [shots, setShots] = useState<Shot[]>(first.shots)
  const [topic, setTopic] = useState<Topic | null>(first.topic)
  const [panel, setPanel] = useState<'emote' | 'topic' | 'at' | null>(null)
  const [atWord, setAtWord] = useState('')
  const [visible, setVisible] = useState<'all' | 'self'>(first.visible)
  const [timer, setTimer] = useState<string | null>(first.timer)
  const [busy, setBusy] = useState('')
  const [over, setOver] = useState(false)
  const [asked, setAsked] = useState(false)
  const atMap = useRef(first.atMap)
  const uploaded = useRef(first.uploaded)
  const drag = useRef<number | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const emotes = useEmotes()
  const all = useRef(shots); all.current = shots
  const sent = useRef(false)
  useEffect(() => { if (!sent.current) saveDraft(key, { text, shots, topic, visible, timer, atMap: atMap.current, uploaded: uploaded.current }) }, [text, shots, topic, visible, timer])
  useEffect(() => { const t = setTimeout(() => { const el = area.current; if (el) { el.focus(); el.selectionStart = el.selectionEnd = el.value.length } }, 30); return () => clearTimeout(t) }, [])
  const clear = () => {
    shots.forEach((x) => URL.revokeObjectURL(x.url)); all.current = []
    setText(''); setShots([]); setTopic(null); setTimer(null); setPanel(null); setAsked(false)
    atMap.current = {}; uploaded.current.clear()
    area.current?.focus()
  }

  const add = (files: Iterable<File>) => {
    if (repost) return
    const imgs = [...files].filter((f) => f.type.startsWith('image/'))
    if (!imgs.length) return
    const room = MAX - all.current.length
    if (imgs.length > room) toast(`最多放 ${MAX} 张图`)
    const next = [...all.current, ...imgs.slice(0, Math.max(0, room)).map((f) => ({ key: ++seq, file: f, url: URL.createObjectURL(f) }))]
    all.current = next
    setShots(next)
  }
  const remove = (key: number) => setShots((l) => { const x = l.find((y) => y.key === key); if (x) URL.revokeObjectURL(x.url); return l.filter((y) => y.key !== key) })

  const insert = (str: string, replaceBack = 0) => {
    const el = area.current!
    const from = el.selectionStart - replaceBack, to = el.selectionEnd
    setText(text.slice(0, from) + str + text.slice(to))
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = from + str.length })
  }
  const change = (v: string, caret: number) => {
    setText(v)
    const m = /@([^\s@]{0,16})$/.exec(v.slice(0, caret))
    if (m && !atMap.current[m[1]]) { setAtWord(m[1]); setPanel('at') } else if (panel === 'at') setPanel(null)
  }
  const pickUser = (u: { uid: string; name: string }) => {
    atMap.current[u.name] = u.uid
    const el = area.current!
    const m = /@([^\s@]{0,16})$/.exec(text.slice(0, el.selectionStart))
    insert(`@${u.name} `, m ? m[0].length : 0)
    setPanel(null)
  }

  const timerSec = timer ? Math.floor(new Date(timer).getTime() / 1000) : 0
  const timerBad = timer !== null && !(timerSec * 1000 > Date.now() + 5 * 60e3)
  const empty = !text.trim() && !shots.length
  const problem = me && !me.isLogin ? '登录后才能发布' : !repost && empty ? '先写点内容，或加一张图' : text.length > 2000 ? `超出 ${text.length - 2000} 字` : timerBad ? '发布时间要晚于现在 5 分钟以上' : ''

  const send = async () => {
    if (sending.current) return
    if (problem || !me) { setAsked(true); return area.current?.focus() }
    sending.current = true
    try {
      const pics: PicInfo[] = []
      for (const [i, x] of shots.entries()) {
        setBusy(`正在上传图片 ${i + 1}/${shots.length}`)
        let p = uploaded.current.get(x.key)
        if (!p) uploaded.current.set(x.key, (p = await upload(x.file)))
        pics.push(p)
      }
      setBusy('正在发布')
      const body = buildBody({ text, atMap: atMap.current, emotes: new Set((emotes.data?.packages ?? []).flatMap((p: any) => (p.type === 4 ? [] : p.emote.map((e: any) => e.text)))), pics, topic, repostId: repost?.id, timer: timer ? timerSec : undefined, privateOnly: visible === 'self', mid: me!.mid })
      if (!repost) await api.post(A + '/x/dynamic/feed/create/submit_check', undefined, { json: { content: body.dyn_req.content, pics }, csrf: 'query', referer: REF })
      const res = await api.post(A + '/x/dynamic/feed/create/dyn', undefined, { json: body, params: { platform: 'web' }, csrf: 'query', referer: REF, timeout: 30000 })
      const id: string | undefined = res?.dyn_id_str
      toast(timer ? '已设为定时发布' : repost ? '已转发' : '已发布', id && !timer ? { action: { label: '查看', onClick: () => nav.go('dynamic', { id }) } } : {})
      void queryClient.invalidateQueries({ predicate: (q) => /^(dyn|following|feed|space)/.test(String(q.queryKey[0])) })
      sent.current = true
      dropDraft(key)
      onClose()
    } catch (e) { toastError(e) } finally { setBusy(''); sending.current = false }
  }

  const toggle = (p: 'emote' | 'topic' | 'at') => setPanel(panel === p ? null : p)
  return <div className={cx(s.form, over && s.over)}
    onDragOver={(e) => { if (!repost && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }}
    onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}
    onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); add(e.clipboardData.files) } }}>
    {topic && <span className={s.topic}><Hash size={14} />{topic.name}<button type="button" aria-label="移除话题" onClick={() => setTopic(null)}><X size={13} /></button></span>}
    <textarea ref={area} className={s.area} style={{ minHeight: `calc(${repost ? 4 : 6} * 1lh + 26px)` }} value={text} rows={repost ? 4 : 6} placeholder={repost ? '说点什么（可以不写）' : '有什么想分享的'} aria-label="动态内容"
      onChange={(e) => change(e.target.value, e.target.selectionStart)}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); void send() } else if (e.key === 'Escape' && panel) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setPanel(null) } }} />
    {repost && <div className={s.quote}><strong>@{repost.author}</strong><p className="clamp2">{repost.text}</p></div>}
    {shots.length > 0 && <div className={s.shots}>
      {shots.map((x, i) => <div key={x.key} className={s.shot} draggable tabIndex={0} aria-label={`第 ${i + 1} 张图，左右方向键调整顺序，Delete 移除`}
        onDragStart={(e) => { drag.current = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)) }}
        onDragOver={(e) => { if (drag.current === null) return; e.preventDefault(); if (drag.current !== i) { setShots(move(shots, drag.current, i)); drag.current = i } }}
        onDragEnd={() => (drag.current = null)}
        onKeyDown={(e) => { if (e.key === 'Delete') remove(x.key); const to = e.key === 'ArrowLeft' ? i - 1 : e.key === 'ArrowRight' ? i + 1 : -1; if (to >= 0 && to < shots.length) setShots(move(shots, i, to)) }}>
        <img src={x.url} alt="" draggable={false} />
        <button type="button" aria-label="移除图片" onClick={() => remove(x.key)}><X size={13} /></button>
      </div>)}
      {shots.length < MAX && <button type="button" className={s.addShot} aria-label="添加图片" onClick={() => file.current?.click()}><ImageIcon size={20} /><span className="num">{shots.length}/{MAX}</span></button>}
    </div>}
    <input ref={file} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden onChange={(e) => { add(e.target.files ?? []); e.target.value = '' }} />

    <div className={s.tools}>
      <IconButton label="表情" on={panel === 'emote'} onClick={() => toggle('emote')}><Smile size={20} /></IconButton>
      {!repost && <IconButton label="图片" onClick={() => file.current?.click()}><ImageIcon size={20} /></IconButton>}
      <IconButton label="提到某人" on={panel === 'at'} onClick={() => { if (panel !== 'at') insert('@'); setAtWord(''); toggle('at') }}><AtSign size={20} /></IconButton>
      {!repost && <IconButton label="话题" on={panel === 'topic'} onClick={() => toggle('topic')}><Hash size={20} /></IconButton>}
      {!repost && <IconButton label="定时发布" on={timer !== null} onClick={() => setTimer(timer === null ? localInput(new Date(Date.now() + 3600e3)) : null)}><Clock size={20} /></IconButton>}
      <span className={s.grow} />
      {text.length > 1800 && <span className={cx(s.len, 'num')} data-bad={text.length > 2000 || undefined}>{text.length}/2000</span>}
      {!repost && <Select<'all' | 'self'> value={visible} onChange={setVisible} options={[{ value: 'all', label: '所有人可见' }, { value: 'self', label: '仅自己可见' }]} />}
    </div>
    {panel === 'emote' && <EmotePanel onPick={insert} />}
    {panel === 'topic' && <TopicPanel onPick={(t) => { setTopic(t); setPanel(null) }} />}
    {panel === 'at' && <MentionPanel keyword={atWord} onPick={pickUser} />}
    {timer !== null && <label className={s.timer}>发布时间<input type="datetime-local" value={timer} min={localInput(new Date(Date.now() + 5 * 60e3))} onChange={(e) => setTimer(e.target.value)} />{timerBad && <span>要晚于现在 5 分钟以上</span>}</label>}
    <div className={s.foot}>
      <span role="status" data-bad={(!busy && asked && !!problem) || undefined}>{busy || (me && !me.isLogin ? '登录后才能发布' : asked ? problem : '')}</span>
      {!busy && (!empty || !!topic) && <Button kind="ghost" onClick={clear}>清空</Button>}
      <Button kind="primary" busy={!!busy} title="Ctrl + Enter" onClick={() => void send()}>{repost ? '转发' : timer !== null ? '定时发布' : '发布'}</Button>
    </div>
  </div>
}

export default function ComposerHost() {
  const { open, seq: n, repost } = useComposer()
  const sending = useRef(false)
  // 关掉只是收起，内容留作草稿。发布途中不让关，免得重开后又发一遍
  const close = () => useComposer.setState({ open: false })
  if (!open) return null
  return <Dialog open top title={repost ? '转发动态' : '发布动态'} width={600} onClose={() => { if (sending.current) toast('正在发布，稍等一下'); else close() }}><Form key={n} repost={repost} onClose={close} sending={sending} /></Dialog>
}
