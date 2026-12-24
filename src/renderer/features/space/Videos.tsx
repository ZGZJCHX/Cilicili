import { useState } from 'react'
import { Play } from 'lucide-react'
import { Button, Empty, ErrorState, Grow, LoadMore, SearchInput, Segmented, VideoGrid, cx } from '@/ui'
import { nav } from '@/lib/nav'
import { A, api, fromSearch, usePaged } from './data'
import { playAll } from './queue'
import s from './space.module.css'

const ORDERS = [{ value: 'pubdate', label: '最新发布' }, { value: 'click', label: '最多播放' }, { value: 'stow', label: '最多收藏' }]

export function Videos({ mid, self }: { mid: number; self: boolean }) {
  const [order, setOrder] = useState('pubdate')
  const [tid, setTid] = useState(0)
  const [keyword, setKeyword] = useState('')
  const q = usePaged(['space', 'videos', mid, order, tid, keyword], async (pn) => {
    const d = await api.get(A + '/x/space/wbi/arc/search', { mid, pn, ps: 40, order, tid, keyword, order_avoided: true, platform: 'web' }, { wbi: true })
    const items = ((d?.list?.vlist ?? []) as any[]).map((v: any) => fromSearch(v, mid))
    return { items, more: pn * 40 < (d?.page?.count ?? 0) && !!items.length, total: d?.page?.count ?? 0, extra: d?.list?.tlist }
  })
  // 分区项来自结果本身；选中某个分区后结果里只剩它，所以另外记住完整的一份
  const [zones, setZones] = useState<any[]>([])
  const list: any[] = Object.values(q.extra ?? {}).sort((a: any, b: any) => b.count - a.count)
  if (!tid && !q.isPending && list.map((z) => z.tid + ':' + z.count).join() !== zones.map((z) => z.tid + ':' + z.count).join()) setZones(list)

  return <>
    <div className={s.toolbar}>
      <Segmented<string> value={order} options={ORDERS} onChange={setOrder} />
      <SearchInput className={s.search} placeholder={self ? '搜索我的投稿' : '搜索 TA 的投稿'} defaultValue={keyword} onSearch={(k) => { setKeyword(k); setTid(0) }} />
      <Grow />
      {!!q.items.length && <span className={cx(s.muted, 'num')}>{q.total} 个视频</span>}
      <Button icon={<Play size={16} />} disabled={!q.items.length} onClick={() => playAll(q.items)}>播放全部</Button>
      {self && <Button onClick={() => nav.go('creator', { tab: 'content' })}>管理稿件</Button>}
    </div>
    {zones.length > 1 && <div className={s.chips}>
      <button type="button" aria-pressed={!tid} onClick={() => setTid(0)}>全部分区</button>
      {zones.map((z) => <button key={z.tid} type="button" aria-pressed={tid === z.tid} onClick={() => setTid(z.tid)}>{z.name}<small className="num">{z.count}</small></button>)}
    </div>}
    {q.error && !q.items.length ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <>
      <VideoGrid items={q.items} loading={q.isPending ? 15 : 0} />
      {!q.isPending && !q.items.length ? <Empty title={keyword ? `没有找到“${keyword}”` : '还没有投稿视频'}>{keyword && <p>换个关键词试试。</p>}</Empty>
        : !q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />}
    </>}
  </>
}
