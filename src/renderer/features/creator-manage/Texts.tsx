import { useState, type ReactNode } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Copy, Ellipsis, ExternalLink, Eye, PencilLine, ThumbsUp, Trash2 } from 'lucide-react'
import { Button, Empty, ErrorState, Grow, IconButton, Img, LoadMore, Skeleton, confirm, openMenu, toast, toastError, type MenuItem } from '@/ui'
import { count, dateTime } from '@/lib/format'
import { nav } from '@/lib/nav'
import { useMe } from '@/lib/me'
import { A, M, REF, api, copy, queryClient, usePaged, useRefreshOnShow, webPage } from './data'
import { Filter, Keep } from './parts'
import s from './manage.module.css'

type View = 'opus' | 'audit' | 'not_passed' | 'article'
const GROUP = { article: 0, audit: 1, not_passed: 3 }
const WRITE = 'https://member.bilibili.com/platform/upload/text/new-edit'

export function Texts({ tabs }: { tabs: ReactNode }) {
  const [view, setView] = useState<View>('opus')
  return <>
    <div className={s.bar}>
      {tabs}
      <Filter<View> value={view} onChange={setView} options={[['opus', '动态'], ['article', '专栏'], ['audit', '审核中'], ['not_passed', '被退回']]} />
      <Grow />
      <Button icon={<PencilLine size={16} />} onClick={() => webPage(WRITE, '写专栏')}>写专栏</Button>
    </div>
    <Keep value={view} render={(v) => (v === 'opus' ? <Opus /> : <Articles view={v} />)} />
  </>
}

function Opus() {
  const mid = useMe()?.mid
  const q = useOpus(mid)
  if (q.error && !q.items.length) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  if (!q.isPending && !q.items.length) return <Empty title="还没有发过图文"><p>在动态页发布的图文和专栏会出现在这里。</p></Empty>
  return <>
    <div className={s.opus}>
      {q.items.map((o) => {
        const url = `https://www.bilibili.com/opus/${o.opus_id}`
        const open = () => nav.go('dynamic', { id: o.opus_id })
        const menu: MenuItem[] = [{ label: '复制链接', icon: <Copy size={16} />, onClick: () => void copy(url) }, { label: '在浏览器打开', icon: <ExternalLink size={16} />, onClick: () => void window.bili.openExternal(url) }]
        return <article key={o.opus_id} className={s.post} onContextMenu={(e) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, menu) }}>
          <div className={s.postMain}>
            <button type="button" className={s.postBody} onClick={open}><p className="clamp2">{String(o.content ?? '').replace(/\[[^\[\]]{1,20}\]/g, '').trim() || '图片动态'}</p></button>
            <div className={s.postFoot}>
              <span className="num"><Eye size={16} />{count(o.stat?.view ?? 0)}</span><span className="num"><ThumbsUp size={16} />{count(o.stat?.like ?? 0)}</span>
              <IconButton small label="更多" onClick={(e) => openMenu(e.currentTarget, menu)}><Ellipsis size={16} /></IconButton>
            </div>
          </div>
          {o.cover?.url && <button type="button" className={s.postCover} aria-label="打开" onClick={open}><Img src={o.cover.url} w={144} h={81} /></button>}
        </article>
      })}
      {q.isPending && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={106} style={{ borderRadius: 'var(--r-in)' }} />)}
    </div>
    {!q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />}
  </>
}

/** 空间图文流用 offset 翻页 */
function useOpus(mid?: number) {
  const q = useInfiniteQuery({
    queryKey: ['cm', 'opus', mid], enabled: !!mid, initialPageParam: '',
    queryFn: ({ pageParam }) => api.get(A + '/x/polymer/web-dynamic/v1/opus/feed/space', { host_mid: mid, offset: pageParam || undefined, page: 1 }, { wbi: true }),
    getNextPageParam: (d: any) => (d?.has_more && d.offset ? (d.offset as string) : undefined),
  })
  return { ...q, items: (q.data?.pages.flatMap((p: any) => p?.items ?? []) ?? []) as any[] }
}

function Articles({ view }: { view: Exclude<View, 'opus'> }) {
  useRefreshOnShow('articles')
  const q = usePaged<any>(['cm', 'articles', view], async (pn) => {
    const d = await api.get(A + '/x/article/creative/article/list', { group: GROUP[view], sort: '', pn, mobi_app: 'pc' })
    const list = d?.artlist, items = list?.articles ?? []
    return { items, more: !!items.length && pn * (list?.page?.ps ?? 20) < (list?.page?.total ?? 0) }
  })
  const remove = async (a: any) => {
    if (!(await confirm({ title: '删除这篇专栏？', body: `“${a.title}”和它的评论、数据会一起删除，不能恢复。`, ok: '删除', danger: true }))) return
    try { await api.post(M + '/x/web/article/delete', { aid: a.id }, REF); toast('已删除'); void queryClient.invalidateQueries({ queryKey: ['cm', 'articles'] }) } catch (e) { toastError(e) }
  }
  if (q.error && !q.items.length) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  if (!q.isPending && !q.items.length) return <Empty title={view === 'audit' ? '没有审核中的专栏' : view === 'not_passed' ? '没有未通过的专栏' : '还没有专栏'}>{view === 'article' && <Button kind="primary" onClick={() => webPage(WRITE, '写专栏')}>写专栏</Button>}</Empty>
  return <>
    <div className={s.list}>
      {q.items.map((a) => {
        const url = `https://www.bilibili.com/read/cv${a.id}`
        const t = a.publish_time || a.ctime
        return <div key={a.id} className={s.item}>
          {a.image_urls?.[0] && <Img src={a.image_urls[0]} w={160} h={90} className={s.thumb} />}
          <button type="button" className={s.itemText} onClick={() => nav.go('article', { cvid: a.id })}>
            <b className="clamp1">{a.title || '未命名'}</b>
            <span className="num">{[t && dateTime(t), a.stats && `阅读 ${count(a.stats.view)}　点赞 ${count(a.stats.like)}　评论 ${count(a.stats.reply)}`].filter(Boolean).join('　')}</span>
            {view === 'not_passed' && a.reason && <span className={s.reason}>{a.reason}</span>}
          </button>
          <Button small kind="ghost" onClick={() => webPage(`${WRITE}?aid=${a.id}`, '编辑专栏')}>编辑</Button>
          <IconButton small label="更多" onClick={(e) => openMenu(e.currentTarget, [{ label: '复制链接', icon: <Copy size={16} />, onClick: () => void copy(url) }, { label: '删除', icon: <Trash2 size={16} />, danger: true, onClick: () => void remove(a) }])}><Ellipsis size={16} /></IconButton>
        </div>
      })}
      {q.isPending && Array.from({ length: 5 }, (_, i) => <Skeleton key={i} h={66} style={{ borderRadius: 'var(--r-in)' }} />)}
    </div>
    {!q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />}
  </>
}
