import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Clock, Search, X } from 'lucide-react'
import { A, api } from '@/lib/api'
import { openLink, resolveLink } from '@/lib/link'
import { nav, useRoute } from '@/lib/nav'
import { cx, IconButton, toast, usePresence } from '@/ui'
import { text } from './convert'
import { addHistory, clearHistory, removeHistory, restoreHistory, setHotOff, useSearchStore } from './store'
import s from './SearchBox.module.css'

const H = { referer: 'https://search.bilibili.com/' }
/** 能直接打开的链接 / BV / av 号 */
const direct = (v: string) => { const r = resolveLink(v); return r && r.name !== 'search' ? r : null }

/** 联想词按输入内容切两段：已经打出来的部分变淡，补全的部分突出 */
function Completion({ word, typed }: { word: string; typed: string }) {
  const i = word.toLowerCase().indexOf(typed.toLowerCase())
  if (!typed || i < 0) return <>{word}</>
  return <><b>{word.slice(0, i)}</b>{word.slice(i, i + typed.length)}<b>{word.slice(i + typed.length)}</b></>
}

export default function SearchBox() {
  const route = useRoute()
  const current = route.name === 'search' ? route.params.q : ''
  const [value, setValue] = useState(current)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  // 只有用键盘走到的词才填进输入框；鼠标划过不改已经打的字
  const [byKey, setByKey] = useState(false)
  const [composing, setComposing] = useState(false)
  const [term, setTerm] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const { history, hotOff } = useSearchStore()
  const type = route.name === 'search' ? route.params.type : undefined
  useEffect(() => { setValue(current); setOpen(false) }, [current, type, route.name])
  // 输入法合成期间不联想
  useEffect(() => {
    if (composing) return
    const t = setTimeout(() => setTerm(value.trim()), 200)
    return () => clearTimeout(t)
  }, [value, composing])

  const typed = value.trim()
  const suggest = useQuery({
    queryKey: ['search', 'suggest', term], enabled: open && !!term, staleTime: 5 * 60e3, retry: false, placeholderData: keepPreviousData,
    queryFn: async (): Promise<string[]> => {
      const r = await window.bili.request({ url: A + '/x/web-interface/suggest', params: { term, highlight: 0 }, referer: H.referer })
      const b = r.body as any
      return (b?.data?.result?.tag ?? b?.result?.tag ?? []).map((t: any) => String(t.value))
    },
  })
  const hot = useQuery({
    queryKey: ['search', 'hot'], enabled: open && !typed && !hotOff, staleTime: 10 * 60e3, retry: false,
    queryFn: async (): Promise<{ keyword: string; name: string }[]> => {
      const d = await api.get(A + '/x/web-interface/wbi/search/square', { limit: 10, platform: 'web' }, { wbi: true, ...H })
      return (d?.trending?.list ?? []).filter((x: any) => !x.goto && !x.uri).map((x: any) => ({ keyword: x.keyword, name: x.show_name || x.keyword }))
    },
  })

  const link = typed ? direct(typed) : null
  // 刚开始打字、第一批联想词还没回来时，历史和热搜先留着，免得整块下拉消失再弹出；之后换词沿用上一批
  const kept = useRef(false)
  const idle = !typed || (kept.current && !link && (!term || suggest.isPending || suggest.isPlaceholderData))
  useEffect(() => { kept.current = open && idle })
  const past = idle ? history.slice(0, 12) : []
  const trending = idle && !hotOff ? hot.data ?? [] : []
  const words = idle || link || !term ? [] : suggest.data ?? []
  /** 下拉里能用上下键走到的所有词，顺序与画面一致 */
  const flat = idle ? [...past, ...trending.map((x) => x.keyword)] : words
  useEffect(() => setActive(-1), [typed, open])
  const picked = byKey ? flat[active] : undefined
  const clear = () => {
    const before = history
    void clearHistory()
    toast('已清空搜索历史', { action: { label: '撤销', onClick: () => void restoreHistory(before) } })
  }

  const submit = (q: string) => {
    q = q.trim()
    if (!q) return
    setOpen(false); input.current?.blur()
    if (direct(q) || /^https?:\/\/(b23\.tv|bili2233\.cn)\//.test(q)) { setValue(current); void openLink(q); return }
    setValue(q); void addHistory(q); nav.go('search', { q })
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) return setOpen(true)
      setByKey(true)
      const n = flat.length + 1 // 多一格给输入框本身
      setActive((a) => ((a + 1 + (e.key === 'ArrowDown' ? 1 : n - 1)) % n) - 1)
    } else if (e.key === 'Enter') { e.preventDefault(); submit(picked ?? value) }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (open) setOpen(false); else input.current?.blur() }
  }

  const option = (i: number, word: string, children: ReactNode, cls: string) => (
    <button type="button" role="option" id={'sb-' + i} aria-selected={active === i} tabIndex={-1} className={cls}
      onPointerMove={() => { if (active !== i || byKey) { setActive(i); setByKey(false) } }} onPointerLeave={() => !byKey && setActive(-1)} onClick={() => submit(word)}>{children}</button>
  )
  const empty = idle ? !past.length && hotOff === false && !hot.isPending && !trending.length : !link && !words.length
  const show = open && !(empty && !(idle && hotOff))
  // 收起时画面停在最后的样子，边缩回搜索框边淡出
  const [keep, leave] = usePresence(show, 220), last = useRef<ReactNode>(null)
  // 点开时移到内容区中间并变宽，和原版客户端一样；不盖住左边的标签。位置在样式里算，这里只量标签占到哪
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { if (open && box.current) box.current.style.setProperty('--lead', (document.querySelector<HTMLElement>('[data-lead]')?.getBoundingClientRect().right ?? 0) / (box.current.currentCSSZoom || 1) + 'px') }, [open])

  if (show) last.current = <>
      {past.length > 0 && <section>
        <header><span>搜索历史</span><button type="button" className={s.link} onClick={clear}>清空</button></header>
        <div className={s.chips}>{past.map((w, i) => <span key={w} className={s.chip} data-active={active === i || undefined}>
          {option(i, w, <><Clock size={13} /><span className="clamp1">{w}</span></>, s.word)}
          <button type="button" aria-label={'删除 ' + w} className={s.del} onClick={() => void removeHistory(w)}><X size={13} /></button>
        </span>)}</div>
      </section>}
      {idle && !hotOff && <section>
        <header><span>热搜</span><button type="button" className={s.link} onClick={() => void setHotOff(true)}>关掉热搜</button></header>
        {hot.isError ? <p className={s.note}>热搜没能加载出来</p> : <div className={s.hot}>
          {trending.map((x, i) => <div key={x.keyword}>{option(past.length + i, x.keyword, <><i className="num" data-top={i < 3 || undefined}>{i + 1}</i><span className="clamp1">{x.name}</span></>, s.row)}</div>)}
          {hot.isPending && Array.from({ length: 10 }, (_, i) => <span key={i} className={s.ghost} />)}
        </div>}
      </section>}
      {idle && hotOff && <div className={s.off}><button type="button" className={s.link} onClick={() => void setHotOff(false)}>显示热搜</button></div>}
      {link && <div className={s.direct}><button type="button" className={cx(s.row)} onClick={() => submit(typed)}><Search size={15} /><span>回车直接打开这个链接</span></button></div>}
      {words.map((w, i) => <div key={w}>{option(i, w, <><Search size={15} /><span className={cx(s.completion, 'clamp1')}><Completion word={text(w)} typed={term} /></span></>, s.row)}</div>)}
  </>
  return <div ref={box} className={s.box} data-open={open || undefined} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false) }}>
    <div className={cx('clear', s.field)}>
      <Search size={16} />
      <input ref={input} role="combobox" aria-label="搜索" aria-expanded={show} aria-controls="sb-list" aria-activedescendant={active >= 0 ? 'sb-' + active : undefined}
        placeholder="搜索或粘贴链接" spellCheck={false}
        value={picked ?? value}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        onChange={(e) => { setValue(e.target.value); setActive(-1); setOpen(true) }}
        onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
        onPaste={(e) => {
          const t = e.clipboardData.getData('text').trim(), el = e.currentTarget
          const replacesAll = !el.value || (el.selectionStart === 0 && el.selectionEnd === el.value.length)
          if (replacesAll && direct(t)) { e.preventDefault(); submit(t) }
        }}
        onKeyDown={onKeyDown} />
      {value && <IconButton small label="清空" onClick={() => { setValue(''); setTerm(''); input.current?.focus() }}><X size={14} /></IconButton>}
    </div>
    {keep && <div className={cx('float', s.drop)} id="sb-list" role="listbox" data-leave={leave || undefined} inert={leave} onPointerDown={(e) => e.preventDefault()}>{last.current}</div>}
  </div>
}
