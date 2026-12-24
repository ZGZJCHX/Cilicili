import { useState } from 'react'
import { Button, Empty, ErrorState, Grow, Img, LoadMore, Segmented, Skeleton } from '@/ui'
import { nav } from '@/lib/nav'
import { A, api, usePaged } from './data'
import s from './space.module.css'

export function Bangumi({ mid, self }: { mid: number; self: boolean }) {
  const [type, setType] = useState(1)
  const q = usePaged(['space', 'bangumi', mid, type], async (pn) => {
    const d = await api.get(A + '/x/space/bangumi/follow/list', { vmid: mid, type, follow_status: 0, pn, ps: 30, platform: 'web' })
    return { items: (d?.list ?? []) as any[], more: pn * 30 < (d?.total ?? 0) && !!d?.list?.length, total: d?.total ?? 0 }
  })
  const hidden = (q.error as any)?.code === 53013
  return <>
    <div className={s.toolbar}><Segmented<number> value={type} options={[{ value: 1, label: '追番' }, { value: 2, label: '追剧' }]} onChange={setType} />{!!q.total && <span className={s.muted}>{q.total} 部</span>}<Grow />{self && <Button onClick={() => nav.go('library', { tab: 'bangumi' })}>管理追番</Button>}</div>
    {hidden ? <Empty title="对方没有公开追番和追剧" /> : q.error && !q.items.length ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      : !q.isPending && !q.items.length ? <Empty title={type === 1 ? '还没有追番' : '还没有追剧'} /> : <>
        <div className={s.posterGrid}>
          {q.items.map((b) => <button key={b.season_id} type="button" className={s.poster} data-plate="grid" onClick={() => nav.go('season', { seasonId: b.season_id })}><span className={s.tile} data-lift>
            <Img src={b.cover} w={200} h={266} className={s.posterImg} />
            <span className="clamp1" title={b.title}>{b.title}</span>
            <small className="clamp1">{(self && b.progress) || b.new_ep?.index_show || b.season_type_name}</small>
          </span></button>)}
          {q.isPending && Array.from({ length: 10 }, (_, i) => <Skeleton key={i} h="auto" style={{ aspectRatio: '3/4', borderRadius: 'var(--r-md)' }} />)}
        </div>
        {!q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />}
      </>}
  </>
}
