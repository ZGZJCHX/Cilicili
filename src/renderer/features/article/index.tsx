import { cssZoom } from '@/lib/settings'
import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CircleDollarSign, Link2, MessageCircle, Star, ThumbsUp } from 'lucide-react'
import { A, api } from '@/lib/api'
import { count, dateTime } from '@/lib/format'
import { useMe } from '@/lib/me'
import type { Routes } from '@/lib/types'
import { Button, Dialog, ErrorState, Page, Skeleton, cx, toast, toastError, useScroller } from '@/ui'
import { Comments } from '@/features/comments/Comments'
import { AuthorPanel } from '@/features/dynamic/AuthorPanel'
import { Paragraphs, fromHtml, headingsOf, type Heading } from '@/features/dynamic/Paragraphs'
import s from './article.module.css'

const REF = 'https://www.bilibili.com/read/'
interface Info { like: number; coin: number; favorite: boolean; attention: boolean; stats: { view: number; like: number; coin: number; favorite: number; reply: number } }

/** 同一篇可能在历史里开了两份（隐藏着的那份 id 相同），只在本页里找 */
const within = (root: HTMLElement | null, id: string) => root?.querySelector<HTMLElement>('#' + id)

function Toc({ list }: { list: Heading[] }) {
  const root = useScroller()
  const [active, set] = useState(list[0]?.id)
  useEffect(() => {
    const el = root.current
    if (!el) return
    const f = () => {
      const top = el.getBoundingClientRect().top + 155 * cssZoom() // 顶栏 75 + 80
      let cur = list[0]?.id
      for (const h of list) { const n = within(el, h.id); if (n && n.getBoundingClientRect().top <= top) cur = h.id }
      set(cur)
    }
    f(); el.addEventListener('scroll', f, { passive: true })
    return () => el.removeEventListener('scroll', f)
  }, [list])
  return <nav className={s.toc} aria-label="目录"><h2>目录</h2>{list.map((h) => <button type="button" key={h.id} data-level={h.level} aria-current={h.id === active || undefined} onClick={() => within(root.current, h.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{h.text}</button>)}</nav>
}

function Actions({ cvid, upMid, info, self }: { cvid: number; upMid: number; info: Info; self: boolean }) {
  const qc = useQueryClient()
  const root = useScroller()
  const [coinOpen, setCoinOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const patch = (p: (x: Info) => Info) => qc.setQueryData<Info>(['article-info', cvid], (x) => x && p(x))
  const run = async (change: (x: Info) => Info, send: () => Promise<unknown>) => {
    const before = info
    patch(change)
    try { await send() } catch (e) { patch(() => before); toastError(e) }
  }
  const liked = info.like === 1
  const like = () => run((x) => ({ ...x, like: liked ? 0 : 1, stats: { ...x.stats, like: x.stats.like + (liked ? -1 : 1) } }), () => api.post(A + '/x/article/like', { id: cvid, type: liked ? 2 : 1 }, { referer: REF }))
  const fav = () => run((x) => ({ ...x, favorite: !x.favorite, stats: { ...x.stats, favorite: x.stats.favorite + (x.favorite ? -1 : 1) } }), async () => { await api.post(A + `/x/article/favorites/${info.favorite ? 'del' : 'add'}`, { id: cvid }, { referer: REF }); })
  const coin = async (n: number) => {
    setBusy(true)
    try {
      await api.post(A + '/x/web-interface/coin/add', { aid: cvid, upid: upMid, multiply: n, avtype: 2 }, { referer: REF })
      patch((x) => ({ ...x, coin: x.coin + n, stats: { ...x.stats, coin: x.stats.coin + n } })); toast('已投币'); setCoinOpen(false)
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  return <div className={s.actions}>
    <button type="button" aria-pressed={liked} onClick={like}><ThumbsUp size={16} fill={liked ? 'currentColor' : 'none'} /><span className="num">{info.stats.like ? count(info.stats.like) : '点赞'}</span></button>
    <button type="button" aria-pressed={info.coin > 0} disabled={self || info.coin >= 1} title={self ? '不能给自己投币' : info.coin ? '已经投过币' : undefined} onClick={() => setCoinOpen(true)}><CircleDollarSign size={16} /><span className="num">{info.stats.coin ? count(info.stats.coin) : '投币'}</span></button>
    <button type="button" aria-pressed={info.favorite} onClick={fav}><Star size={16} fill={info.favorite ? 'currentColor' : 'none'} /><span className="num">{info.stats.favorite ? count(info.stats.favorite) : '收藏'}</span></button>
    <button type="button" onClick={() => within(root.current, 'cv-comments-' + cvid)?.scrollIntoView({ behavior: 'smooth' })}><MessageCircle size={16} /><span className="num">{info.stats.reply ? count(info.stats.reply) : '评论'}</span></button>
    <button type="button" onClick={() => void window.bili.clipboard.writeText(`${REF}cv${cvid}`).then(() => toast('已复制链接'))}><Link2 size={16} /><span>复制链接</span></button>
    <Dialog open={coinOpen} onClose={() => setCoinOpen(false)} title="投币" width={360} footer={<><Button busy={busy} onClick={() => void coin(1)}>投 1 枚</Button></>}><p>给这篇专栏投硬币。</p></Dialog>
  </div>
}

export default function ArticlePage({ cvid, reply }: Routes['article']) {
  const me = useMe()
  const q = useQuery({ queryKey: ['article', cvid], queryFn: () => api.get(A + '/x/article/view', { id: cvid }, { wbi: true, referer: REF }) })
  const info = useQuery({ queryKey: ['article-info', cvid], queryFn: () => api.get<Info>(A + '/x/article/viewinfo', { id: cvid }, { referer: REF }) })
  const d = q.data
  const content = useMemo(() => {
    if (!d) return null
    const paras: any[] | undefined = d.opus?.content?.paragraphs
    if (paras?.length) return { body: <Paragraphs paras={paras} idPrefix={'cv' + cvid} />, headings: headingsOf(paras, 'cv' + cvid) }
    return fromHtml(d.content ?? '', 'cv' + cvid)
  }, [d, cvid])
  const banner: string = d?.banner_url
  const toc = content && content.headings.length > 1 ? content.headings : null

  return <Page>
    {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      : !d || !content ? <div className={s.wrap}><div className={s.layout}><div className={s.main}><Skeleton h={34} w="80%" /><Skeleton w={260} style={{ marginTop: 16 }} />{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} h={16} w={i % 3 === 2 ? '60%' : '100%'} style={{ marginTop: 20 }} />)}</div></div></div>
        : <div className={s.wrap}><div className={s.layout}>
          <article className={s.main}>
            {banner && <img className={s.banner} src={banner.replace(/^http:/, 'https:') + '@1520w.webp'} alt="" />}
            <h1 className="selectable">{d.title}</h1>
            <div className={cx(s.meta, 'num')}>
              <span>{dateTime(d.publish_time)}</span><span>{count(info.data?.stats.view ?? d.stats?.view)}阅读</span>{!!d.words && <span>{count(d.words)}字</span>}{d.categories?.length ? <span>{d.categories.at(-1).name}</span> : null}
            </div>
            {content.body}
            {info.data && <Actions cvid={cvid} upMid={d.author.mid} info={info.data} self={me?.mid === d.author.mid} />}
          </article>
          <aside className={s.side}>
            {d.author && <AuthorPanel mid={d.author.mid} name={d.author.name} face={d.author.face} following={!!info.data?.attention} self={me?.mid === d.author.mid} />}
            {toc && <Toc list={toc} />}
          </aside>
          {/* 宽屏时评论自成一列，边读边看；窄了排到正文下面 */}
          <div id={'cv-comments-' + cvid} className={s.comments}><Comments oid={cvid} type={12} upMid={d.author?.mid} focus={reply} /></div>
        </div></div>}
  </Page>
}
