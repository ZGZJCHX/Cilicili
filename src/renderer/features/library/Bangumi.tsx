import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Ellipsis } from 'lucide-react'
import { A, api } from '@/lib/api'
import { useMe } from '@/lib/me'
import { nav } from '@/lib/nav'
import { Button, Empty, ErrorState, IconButton, Img, LoadMore, Page, Segmented, Select, Skeleton, cx, openMenu, toast, toastError, hang } from '@/ui'
import { Head } from './parts'
import { removeUndoable, useHidden } from './store'
import { queryClient } from '@/lib/query'
import s from './library.module.css'

interface Follow {
  season_id: number; season_type_name: string; title: string; cover: string; badge: string; total_count: number; is_finish: 0 | 1; is_started: 0 | 1
  new_ep?: { index_show?: string; pub_time?: string }; renewal_time?: string; publish?: { pub_time_show?: string }
  follow_status: number; progress: string; rating?: { score: number }
}
const STATUS = [{ value: 0, label: '全部' }, { value: 1, label: '想看' }, { value: 2, label: '在看' }, { value: 3, label: '看过' }]

export function Bangumi() {
  const me = useMe(), hidden = useHidden((x) => x.keys)
  const [type, setType] = useState(1), [status, setStatus] = useState(0)
  const CACHE = ['library', 'follow']
  const query = useInfiniteQuery({
    queryKey: [...CACHE, me?.mid, type, status], enabled: !!me?.mid, initialPageParam: 1,
    queryFn: ({ pageParam }) => api.get(A + '/x/space/bangumi/follow/list', { vmid: me!.mid, type, follow_status: status, pn: pageParam, ps: 24, platform: 'web' }),
    getNextPageParam: (p: any) => (p.pn * p.ps < p.total ? p.pn + 1 : undefined),
  })
  const list: Follow[] = (query.data?.pages.flatMap((p: any) => p.list ?? []) ?? []).filter((b: Follow) => !hidden.has('b:' + b.season_id))
  const total = (query.data?.pages[0] as any)?.total
  const noun = type === 1 ? '追番' : '追剧'

  const mark = async (b: Follow, st: number) => {
    try {
      await api.post(A + '/pgc/web/follow/status/update', { season_id: b.season_id, status: st })
      await queryClient.invalidateQueries({ queryKey: CACHE }); toast(`已标记为${STATUS[st].label}`)
    } catch (e) { toastError(e) }
  }
  const unfollow = (b: Follow) => removeUndoable(`已取消${noun}《${b.title}》`, {
    keys: ['b:' + b.season_id], cache: CACHE,
    commit: () => api.post(A + '/pgc/web/follow/del', { season_id: b.season_id }),
    prune: (p) => ({ ...p, list: p.list.filter((x: Follow) => x.season_id !== b.season_id) }),
  })
  const menu = (b: Follow) => [
    ...STATUS.slice(1).map((o) => ({ label: `标记为${o.label}`, on: b.follow_status === o.value, onClick: () => mark(b, o.value) })),
    { sep: true, label: '' },
    { label: `取消${noun}`, danger: true, onClick: () => unfollow(b) },
  ]
  /** 能算出看到第几话时画进度条 */
  const percent = (b: Follow) => { const n = /看到第(\d+)话/.exec(b.progress)?.[1]; return n && b.total_count > 0 ? Math.min(100, (+n / b.total_count) * 100) : 0 }

  if (me && !me.isLogin) return <Page><Empty title="登录后才能看追番"><Button kind="primary" onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></Empty></Page>
  return <Page>
    <Head>
      <Segmented value={type} options={[{ value: 1, label: '追番' }, { value: 2, label: '追剧' }]} onChange={(v) => setType(v)} />
      <Select label="状态" value={status} options={STATUS} onChange={(v) => setStatus(v)} />
      {total !== undefined && <span className={s.sum}>共 <span className="num">{total}</span> 部</span>}
    </Head>
    {query.isPending ? <div className={s.follows}>{Array.from({ length: 12 }, (_, i) => <div key={i} className={s.follow}><Skeleton h="auto" style={{ aspectRatio: '3/4', borderRadius: 'var(--r-md)' }} /><div><Skeleton w="80%" /><Skeleton w="55%" /><Skeleton w="65%" /></div></div>)}</div>
      : query.isError && !list.length ? <ErrorState error={query.error} onRetry={() => query.refetch()} />
      : !list.length ? <Empty title={status ? `没有标记为${STATUS[status].label}的内容` : `还没有${noun}`}><p>在剧集页点{noun}，就会出现在这里。</p><Button onClick={() => nav.go('bangumi')}>去番剧影视看看</Button></Empty>
      : <>
        <div className={s.follows}>{list.map((b) => {
          const open = () => nav.go('season', { seasonId: b.season_id }), pct = percent(b), idle = !b.progress || b.progress === '尚未观看'
          return <article key={b.season_id} className={s.fcard} data-plate="row" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open() }} onContextMenu={(e) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, menu(b)) }}><div className={s.follow} data-lift>
            <div className={s.poster}><Img src={b.cover} w={120} h={160} />{b.badge === '大会员' && <span>{b.badge}</span>}</div>
            <div>
              <h3 className={cx('clamp2', hang(b.title))} title={b.title}>{b.title}</h3>
              <p className={cx('clamp1', !idle && s.prog)}>{idle ? '还没看' : b.progress}</p>
              {pct > 0 && <div className={s.track}><i style={{ width: pct + '%' }} /></div>}
              <p className="clamp1">{[b.new_ep?.index_show || (b.is_started ? '' : '即将开播'), b.season_type_name, b.rating && `${b.rating.score} 分`].filter(Boolean).join(' · ')}</p>
              <p className="clamp1" title={b.renewal_time}>{!b.is_finish && b.renewal_time ? b.renewal_time : !b.is_started ? b.publish?.pub_time_show : b.new_ep?.pub_time ? `${b.new_ep.pub_time.slice(0, 10)} 更新` : b.renewal_time}</p>
            </div>
            <IconButton small label="追番操作" className={s.more} onClick={(e) => { e.stopPropagation(); openMenu(e.currentTarget, menu(b)) }}><Ellipsis size={16} /></IconButton>
          </div></article>
        })}</div>
        <LoadMore more={query.hasNextPage} busy={query.isFetchingNextPage} error={query.isError ? query.error : undefined} onLoad={() => query.fetchNextPage()} />
      </>}
  </Page>
}
