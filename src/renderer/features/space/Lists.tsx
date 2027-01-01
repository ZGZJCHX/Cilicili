import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Play } from 'lucide-react'
import { Button, Empty, ErrorState, Grow, IconButton, LoadMore, Segmented, Skeleton, VideoGrid } from '@/ui'
import { count } from '@/lib/format'
import { nav } from '@/lib/nav'
import { A, api, collPage, toColls, useCols, usePaged } from './data'
import { collAll, upTo } from './collections'
import s from './space.module.css'

/** 一个合集一行，露出前几个视频 */
export function Lists({ mid, me }: { mid: number; me: number }) {
  const [ref, cols] = useCols(272)
  const q = usePaged(['space', 'lists', mid], async (pn) => {
    const d = await api.get(A + '/x/polymer/web-space/seasons_series_list', { mid, page_num: pn, page_size: 20 }, { wbi: true })
    return { items: toColls(d?.items_lists), more: pn * 20 < (d?.items_lists?.page?.total ?? 0) }
  })
  if (q.error && !q.items.length) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  if (!q.isPending && !q.items.length) return <Empty title="还没有合集和系列" />
  return <>
    <div ref={ref} className={s.sections}>
      {q.items.map((c) => <section key={c.kind + c.id}>
        <div className={s.sectionHead}>
          <h2 className="clamp1" title={c.title}>{c.title}</h2><span className="num">{c.kind === 's' ? '合集' : '系列'}　{c.total} 个视频</span>
          <Button small kind="ghost" icon={<Play size={14} />} onClick={() => void collAll(mid, c, me)}>播放全部</Button>
          {c.total > Math.min(cols, c.videos.length) && <Button small kind="ghost" onClick={() => nav.go('space', { mid, tab: `lists:${c.kind}${c.id}` })}>查看全部</Button>}
        </div>
        <VideoGrid items={c.videos.slice(0, cols)} />
      </section>)}
      {q.isPending && <VideoGrid items={[]} loading={(cols || 4) * 2} />}
    </div>
    {!q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />}
  </>
}

export function ListDetail({ mid, me, kind, id }: { mid: number; me: number; kind: 's' | 'r'; id: number }) {
  const [reverse, setReverse] = useState(false)
  const q = usePaged(['space', 'list', mid, kind, id, reverse], async (pn) => {
    const p = await collPage(mid, kind, id, pn, reverse, me)
    return { items: p.videos, more: pn * 30 < p.total && !!p.videos.length, total: p.total, extra: p.meta }
  })
  const series = useQuery({ queryKey: ['space', 'series-meta', id], enabled: kind === 'r', queryFn: () => api.get(A + '/x/series/series', { series_id: id }) }).data
  const meta = kind === 's' ? q.extra : series?.meta
  return <>
    <div className={s.listHead}>
      <IconButton label="全部合集和系列" onClick={() => upTo(mid, 'lists')}><ArrowLeft size={18} /></IconButton>
      <div className={s.listTitle}>
        {meta ? <h2 className="clamp1">{meta.title ?? meta.name}</h2> : <Skeleton w={260} h={22} />}
        <p className="clamp1" title={meta?.description}>{kind === 's' ? '合集' : '系列'}　<span className="num">{count(q.total ?? 0)} 个视频</span>{meta?.description && `　${meta.description}`}</p>
      </div>
      <Grow />
      <Segmented value={reverse ? 1 : 0} options={[{ value: 0, label: kind === 's' ? '默认顺序' : '新的在前' }, { value: 1, label: kind === 's' ? '倒序' : '旧的在前' }]} onChange={(v) => setReverse(!!v)} />
      <Button kind="primary" icon={<Play size={15} fill="currentColor" />} onClick={() => void collAll(mid, { kind, id }, me, reverse)}>播放全部</Button>
    </div>
    {q.error && !q.items.length ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <>
      <VideoGrid items={q.items} loading={q.isPending ? 12 : 0} />
      {!q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />}
    </>}
  </>
}
