import { cssZoom } from '@/lib/settings'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw, Smartphone, ThumbsDown, Undo2 } from 'lucide-react'
import type { FeedCard } from '../../../main/features/_feed-core'
import { Button, ErrorState, LoadMore, Page, Skeleton, Tip, VideoCard } from '@/ui'
import { isIdle, useIdle } from '@/lib/idle'
import { goBack, loadMore, refresh, useFeed } from './store'
import { ContinueStrip } from './Continue'
import { Dislike } from './Dislike'
import { AppLogin } from './AppLogin'
import s from './home.module.css'

const GAP = 20, ROW_GAP = 40
/** 列数由宽度决定，这样能算出整行，也能给屏幕外的卡片准确占位 */
const layout = (w: number) => { const cols = Math.max(2, Math.floor((w + GAP) / ((w < 1000 ? 236 : 276) + GAP))); return { cols, card: (w - GAP * (cols - 1)) / cols } }

const Cell = memo(function Cell({ v, onDislike }: { v: FeedCard; onDislike(v: FeedCard): void }) {
  return <div className={s.cell}><VideoCard v={v} menu={[{ label: '不感兴趣', icon: <ThumbsDown size={16} />, onClick: () => onDislike(v) }]} /></div>
})

/** 从侧栏去别的页再回来，组件会重建，列表还在，位置也要还在 */
let lastTop = 0

export default function Home() {
  const { items, hidden, busy, error, status, past } = useFeed()
  const page = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [disliked, setDisliked] = useState<FeedCard | null>(null)
  const [login, setLogin] = useState(false)
  const jump = useRef<number | null>(items.length ? lastTop : null)

  useLayoutEffect(() => {
    const measure = () => { const w = box.current?.clientWidth; if (w) setWidth(w) } // 页面隐藏时宽度为 0，忽略
    measure()
    const ro = new ResizeObserver(measure); ro.observe(box.current!)
    return () => ro.disconnect()
  }, [])
  useEffect(() => { const f = useFeed.getState(); if (!f.items.length && !f.error) void loadMore() }, [])

  const { cols, card } = layout(width || 1600)
  const list = useMemo(() => items.filter((x) => !hidden.has(x.bvid)), [items, hidden])
  // 末尾的空位用骨架补成整行，再多留一行；下一页来了原地换上，不跳
  const blanks = error ? 0 : Math.max(cols * 4 - list.length, (cols - (list.length % cols)) % cols + cols)
  const h = Math.round(card * .5625) + 80 // 封面 + 两行标题和作者行

  // 提前备好几屏，往下滑不用等；回到前台时再补一次
  const idle = useIdle()
  const ahead = () => {
    track()
    const e = page.current, f = useFeed.getState()
    if (!e?.clientHeight || !f.items.length || f.busy || f.error) return
    const short = isIdle() // 让路时只补满眼前这一屏，看第一个骨架露没露出来
      ? (box.current!.children[box.current!.querySelectorAll('article').length]?.getBoundingClientRect().top ?? 0) < e.getBoundingClientRect().bottom
      : e.scrollHeight - e.scrollTop - e.clientHeight < 3200
    if (short) void loadMore()
  }
  useEffect(() => { ahead() }, [items, busy, width, idle])
  useEffect(() => { const e = page.current!; e.addEventListener('scroll', ahead, { passive: true }); return () => e.removeEventListener('scroll', ahead) }, [])

  /** 这一批里滚到过的最低位置，换一批时用来区分看过和没看过的 */
  const deepest = useRef(0)
  const track = () => { const e = page.current; if (!e?.clientHeight) return; lastTop = e.scrollTop; deepest.current = Math.max(deepest.current, e.scrollTop + e.clientHeight) }
  const renew = () => {
    if (!list.length) { if (!busy) void loadMore(); return }
    track()
    const e = page.current!, start = (box.current!.getBoundingClientRect().top - e.getBoundingClientRect().top) / cssZoom() + e.scrollTop
    const rows = Math.ceil((deepest.current - start) / (h + ROW_GAP))
    refresh(new Set(list.slice(0, rows * cols).map((v) => v.bvid)), e.scrollTop, cols * 4)
    e.scrollTop = 0; deepest.current = 0
  }
  const back = () => { jump.current = goBack(); deepest.current = jump.current + page.current!.clientHeight }
  useLayoutEffect(() => { if (jump.current !== null && page.current && width) { page.current.scrollTop = jump.current; jump.current = null } }, [items, width])

  const keys = useRef(renew); keys.current = renew
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'r' || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return
      if ((e.target as HTMLElement).closest?.('input,textarea,[contenteditable],[role=dialog]') || document.querySelector('[role=dialog]')) return
      e.preventDefault(); keys.current()
    }
    addEventListener('keydown', k); return () => removeEventListener('keydown', k)
  }, [])

  return <>
    <Page ref={page} fabs={<>
      {past.length > 0 && <Tip text="回到上一批"><button type="button" aria-label="回到上一批" onClick={back}><Undo2 size={20} /></button></Tip>}
      <Tip text="换一批 R"><button type="button" aria-label="换一批" onClick={renew}><RefreshCw size={20} /></button></Tip>
    </>}>
      <div className={s.top}>
        <ContinueStrip cols={cols} aside={status && status.auth !== 'ok' && <Button small kind="ghost" className={s.aside} icon={<Smartphone size={16} />} onClick={() => setLogin(true)}>扫码启用手机端推荐</Button>} />
      </div>
      <div ref={box} className={s.grid} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, rowGap: ROW_GAP, '--h': h + 'px' } as React.CSSProperties}>
        {list.map((v) => <Cell key={v.bvid} v={v} onDislike={setDisliked} />)}
        {Array.from({ length: blanks }, (_, i) => <div key={'s' + i} className={s.cell} style={{ height: h }}><Skeleton h="auto" style={{ borderRadius: 'var(--r-in)', aspectRatio: '16/9' }} /><Skeleton w="92%" style={{ marginTop: 12 }} /><Skeleton w="55%" style={{ marginTop: 8 }} /></div>)}
      </div>
      {error && (list.length ? <LoadMore more busy={busy} error={error} onLoad={() => void loadMore()} /> : <ErrorState error={error} onRetry={() => void loadMore()} />)}
    </Page>
    {disliked && <Dislike v={disliked} onClose={() => setDisliked(null)} />}
    {login && <AppLogin onClose={() => setLogin(false)} />}
  </>
}
