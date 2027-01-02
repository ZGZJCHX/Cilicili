import { useCallback, useRef, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { A, api } from '@/lib/api'
import { nav } from '@/lib/nav'
import { useMe } from '@/lib/me'
import { Button, Chev, Empty, ErrorState, Fold, Img, Skeleton, Spinner, Tabs, cx, hang } from '@/ui'
import { hasUpdate, type FollowItem } from './data'
import s from './bangumi.module.css'

const jump = (id: string) => (e: React.MouseEvent) => (e.currentTarget as HTMLElement).closest('[data-pgc]')?.querySelector('#' + id)?.scrollIntoView({ behavior: 'smooth' })

export function Following() {
  const me = useMe()
  const [type, setType] = useState<1 | 2>(1)
  const [status, setStatus] = useState(0)
  const [open, setOpen] = useState(false)
  // 收起时正好两行
  const [cols, setCols] = useState(6)
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const ro = new ResizeObserver(() => { if (el.clientWidth) setCols(getComputedStyle(el).gridTemplateColumns.split(' ').length) })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const q = useInfiniteQuery({
    queryKey: ['pgc-follow', me?.mid, type, status], enabled: !!me?.isLogin, initialPageParam: 1,
    queryFn: ({ pageParam }) => api.get<{ list: FollowItem[] | null; total: number; pn: number; ps: number }>(A + '/x/space/bangumi/follow/list', { vmid: me!.mid, type, follow_status: status, pn: pageParam, ps: 24, platform: 'web' }),
    getNextPageParam: (l) => (l.pn * l.ps < l.total && l.list?.length ? l.pn + 1 : undefined),
  })
  const list = q.data?.pages.flatMap((p) => p.list ?? []) ?? []
  const total = q.data?.pages[0]?.total ?? 0
  const login = me && !me.isLogin, head = useRef<HTMLDivElement>(null)
  const card = (x: FollowItem) => <button key={x.season_id} className={s.fcard} data-plate="row" onClick={() => nav.go('season', { seasonId: x.season_id })} title={x.title}><span className={s.flift} data-lift>
    <Img src={x.cover} w={78} h={104} className={s.fcover} />
    <span className={s.ftext}>
      <b className={cx('clamp2', hang(x.title))}>{x.title}</b>
      <span className="clamp1">{x.progress || '还没看'}</span>
      <small className="clamp1">{hasUpdate(x) && <em>有更新</em>}{x.new_ep?.index_show}</small>
    </span>
  </span></button>
  return <section className={s.section}>
    <div ref={head} className={s.head}>
      <h2>我在追</h2>
      <Tabs value={type} onChange={(v) => { setType(v); setOpen(false) }} options={[{ value: 1, label: '番剧' }, { value: 2, label: '影视' }]} />
      <Tabs value={status} onChange={(v) => { setStatus(v); setOpen(false) }} options={[{ value: 0, label: '全部' }, { value: 2, label: '在看' }, { value: 1, label: '想看' }, { value: 3, label: '看过' }]} />
      <span className={s.jumps}><Button small kind="ghost" onClick={jump('pgc-timeline')}>时间表</Button><Button small kind="ghost" onClick={jump('pgc-index')}>索引</Button></span>
    </div>
    {login ? <Empty small title="登录后能看到你追的番"><Button kind="primary" onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></Empty>
      : q.error && !list.length ? <ErrorState small error={q.error} onRetry={() => q.refetch()} />
      : q.isPending ? <div className={s.follow}>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={116} style={{ borderRadius: 'var(--r-in)' }} />)}</div>
      : !list.length ? <Empty small title={status ? '这个分类里还没有内容' : '还没有追任何内容'}><p>在下面的时间表或索引里挑一部，打开后点追番。</p></Empty>
      : <>
        <div className={s.follow} ref={measure}>{list.slice(0, cols * 2).map(card)}</div>
        {/* 两行以后的另放一张同宽同列的网格，收起就是 0 高 */}
        <Fold key={type + '-' + status} id="follow-rest" open={open} back={head}><div className={s.follow} data-rest>{list.slice(cols * 2).map(card)}</div></Fold>
        {(total > cols * 2 || open) && <div className={s.more}>
          <Button small kind="ghost" icon={<Chev size={14} />} aria-expanded={open} aria-controls="follow-rest" onClick={() => setOpen(!open)}>{open ? '收起' : `展开全部 ${total} 部`}</Button>
          {open && q.hasNextPage && (q.isFetchingNextPage ? <Spinner size={18} /> : <Button small onClick={() => q.fetchNextPage()}>再加载一些</Button>)}
        </div>}
      </>}
  </section>
}
