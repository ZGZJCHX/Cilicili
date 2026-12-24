import { useEffect, useRef, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Empty, ErrorState, LoadMore, SearchInput, Skeleton } from '@/ui'
import { DynamicCard } from '@/features/dynamic/DynamicCard'
import { A, FEATURES, api } from './data'
import s from './space.module.css'

export function Dynamics({ mid, self }: { mid: number; self: boolean }) {
  const [keyword, setKeyword] = useState('')
  const [gone, setGone] = useState<string[]>([])
  const q = useInfiniteQuery({
    queryKey: ['space', 'dynamic', mid, keyword],
    initialPageParam: { page: 1, offset: '' },
    queryFn: ({ pageParam: p }) => keyword
      ? api.get(A + '/x/polymer/web-dynamic/v1/feed/space/search', { host_mid: mid, keyword, page: p.page, offset: p.offset, features: 'itemOpusStyle' }, { wbi: true })
      : api.get(A + '/x/polymer/web-dynamic/v1/feed/space', { host_mid: mid, offset: p.offset, timezone_offset: -480, features: FEATURES }, { wbi: true }),
    getNextPageParam: (d: any, all) => (d?.has_more && d.items?.length ? { page: all.length + 1, offset: d.offset } : undefined),
  })
  const items = q.data?.pages.flatMap((p: any) => p?.items ?? []).filter((x: any) => !['DYNAMIC_TYPE_AD', 'DYNAMIC_TYPE_APPLET'].includes(x.type) && !gone.includes(x.id_str)) ?? []
  // 宽屏分两栏；按序号轮流放，接着加载时已有的卡片不会换位置
  const ref = useRef<HTMLDivElement>(null)
  const [two, setTwo] = useState(false)
  useEffect(() => { const e = ref.current; if (!e) return; const ro = new ResizeObserver(() => e.clientWidth && setTwo(e.clientWidth >= 1280)); ro.observe(e); return () => ro.disconnect() }, [])
  const cols = two ? [0, 1] : [0]

  return <div ref={ref}>
    <div className={s.toolbar}><SearchInput className={s.search} placeholder={self ? '搜索我的动态' : '搜索 TA 的动态'} onSearch={setKeyword} /></div>
    {q.error && !items.length ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <>
      <div className={s.feed} data-two={two || undefined}>
        {cols.map((c) => <div key={c}>
          {items.filter((_, i) => i % cols.length === c).map((x: any) => <DynamicCard key={x.id_str} raw={x} onRemoved={(id) => setGone((g) => [...g, id])} />)}
          {q.isPending && [0, 1, 2].map((i) => <Skeleton key={i} h={260} style={{ borderRadius: 'var(--r-in)' }} />)}
        </div>)}
      </div>
      {!q.isPending && !items.length && !q.hasNextPage ? <Empty title={keyword ? `没有找到“${keyword}”` : '还没有发过动态'} />
        : !q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />}
    </>}
  </div>
}
