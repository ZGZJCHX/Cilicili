import { ThumbsUp } from 'lucide-react'
import { Empty, ErrorState, Img, LoadMore, Skeleton } from '@/ui'
import { useInfiniteQuery } from '@tanstack/react-query'
import { nav } from '@/lib/nav'
import { A, api } from './data'
import s from './space.module.css'

/** 图文和专栏是同一个接口，按 type 分开 */
export function Opus({ mid, type }: { mid: number; type: 'dynamic' | 'article' }) {
  const q = useInfiniteQuery({
    queryKey: ['space', 'opus', mid, type], initialPageParam: { page: 1, offset: '' },
    queryFn: ({ pageParam: p }) => api.get(A + '/x/polymer/web-dynamic/v1/opus/feed/space', { host_mid: mid, page: p.page, offset: p.offset, type }, { wbi: true }),
    getNextPageParam: (d: any, all) => (d?.has_more && d.items?.length ? { page: all.length + 1, offset: d.offset } : undefined),
  })
  // 专栏封面是横的，照视频的比例放
  const wide = type === 'article'
  const items: any[] = q.data?.pages.flatMap((p: any) => p?.items ?? []) ?? []
  if (q.error && !items.length) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  if (!q.isPending && !items.length) return <Empty title={wide ? '还没有写过专栏' : '还没有发过图文'} />
  return <>
    <div className={s.opusGrid} data-wide={wide || undefined}>
      {items.map((o) => <button key={o.opus_id} type="button" className={s.opus} data-plate="grid" data-text={!o.cover || undefined} onClick={() => nav.go('dynamic', { id: o.opus_id })}><span className={s.tile} data-lift>
        {o.cover && <Img src={o.cover.url} w={wide ? 340 : 300} h={wide ? 191 : 300} className={s.opusImg} />}
        <span className={o.cover ? 'clamp2' : s.opusText}>{o.content || '查看图片'}</span>
        <small className="num"><ThumbsUp size={12} />{o.stat?.like || 0}</small>
      </span></button>)}
      {q.isPending && Array.from({ length: 12 }, (_, i) => <Skeleton key={i} h={wide ? 250 : 300} style={{ borderRadius: 'var(--r-in)' }} />)}
    </div>
    {!q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />}
  </>
}
