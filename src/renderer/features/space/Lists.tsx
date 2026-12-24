import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Play } from 'lucide-react'
import { Button, Empty, ErrorState, Grow, IconButton, Img, LoadMore, Segmented, Skeleton, VideoGrid, cx, hang } from '@/ui'
import { ago, count } from '@/lib/format'
import { nav } from '@/lib/nav'
import { A, api, collPage, toColls, usePaged } from './data'
import { collAll, upTo } from './collections'
import s from './space.module.css'

export function Lists({ mid, me }: { mid: number; me: number }) {
  const q = usePaged(['space', 'lists', mid], async (pn) => {
    const d = await api.get(A + '/x/polymer/web-space/seasons_series_list', { mid, page_num: pn, page_size: 20 }, { wbi: true })
    return { items: toColls(d?.items_lists), more: pn * 20 < (d?.items_lists?.page?.total ?? 0) }
  })
  if (q.error && !q.items.length) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  if (!q.isPending && !q.items.length) return <Empty title="还没有合集和系列" />
  return <>
    <div className={s.collGrid}>
      {q.items.map((c) => <article key={c.kind + c.id} data-plate="grid" className={s.coll} tabIndex={0} onClick={() => nav.go('space', { mid, tab: `lists:${c.kind}${c.id}` })} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) nav.go('space', { mid, tab: `lists:${c.kind}${c.id}` }) }}><div className={s.lift} data-lift="">
        <div className={s.collCover}><Img src={c.cover} w={340} h={191} className={s.cover} /><span className="num">{c.total} 个视频</span>
          <button type="button" onClick={(e) => { e.stopPropagation(); void collAll(mid, c, me) }}><Play size={14} fill="currentColor" />播放全部</button></div>
        <h3 className={cx('clamp2', hang(c.title))} title={c.title}>{c.title}</h3>
        <p>{c.kind === 's' ? '合集' : '系列'}{c.time ? `　更新于 ${ago(c.time)}` : ''}</p>
      </div></article>)}
      {q.isPending && Array.from({ length: 8 }, (_, i) => <Skeleton key={i} h="auto" style={{ aspectRatio: '16/10', borderRadius: 'var(--r-in)' }} />)}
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
