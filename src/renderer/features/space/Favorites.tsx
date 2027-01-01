import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Folder, Play } from 'lucide-react'
import { Button, Empty, ErrorState, Grow, IconButton, Img, LoadMore, SearchInput, Segmented, Skeleton, VideoGrid, cx, hang, toastError } from '@/ui'
import { count } from '@/lib/format'
import { nav } from '@/lib/nav'
import type { VideoItem } from '@/lib/types'
import { A, api, usePaged } from './data'
import { playAll } from './queue'
import { upTo } from './collections'
import s from './space.module.css'

export function Favorites({ mid, self }: { mid: number; self: boolean }) {
  const q = usePaged(['space', 'folders', mid], async (pn) => {
    const d = await api.get(A + '/x/v3/fav/folder/created/list', { up_mid: mid, pn, ps: 40, platform: 'web' })
    // attr 第 0 位 = 私密；看别人时不展示
    return { items: ((d?.list ?? []) as any[]).filter((f) => self || !(f.attr & 1)), more: !!d?.has_more }
  })
  if (q.error && !q.items.length) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  if (!q.isPending && !q.items.length) return <Empty title={self ? '你还没有收藏夹' : '没有公开的收藏夹'}>{!self && <p>对方没有建收藏夹，或者设成了不公开。</p>}</Empty>
  return <>
    {self && <div className={s.toolbar}><Button onClick={() => nav.go('library', { tab: 'fav' })}>管理收藏夹</Button></div>}
    <div className={s.collGrid}>
      {q.items.map((f) => <button key={f.id} type="button" data-plate="grid" className={s.coll} onClick={() => nav.go('space', { mid, tab: `fav:${f.id}` })}><div className={s.lift} data-lift="">
        <span className={s.collCover}>{f.cover ? <Img src={f.cover} w={340} h={191} className={s.cover} /> : <span className={s.noCover}><Folder size={28} /></span>}<span className="num">{f.media_count} 个内容</span></span>
        <h3 className={cx('clamp1', hang(f.title))} title={f.title}>{f.title}</h3>
        <p>{self ? (f.attr & 1 ? '私密' : '公开') : `${count(f.view_count)}次浏览`}</p>
      </div></button>)}
      {q.isPending && Array.from({ length: 8 }, (_, i) => <Skeleton key={i} h="auto" style={{ aspectRatio: '16/10', borderRadius: 'var(--r-in)' }} />)}
    </div>
    {!q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />}
  </>
}

const media = (m: any): VideoItem & { dead: boolean } => {
  const dead = !!m.attr && m.title === '已失效视频'
  return { key: m.type + ':' + m.id, bvid: m.bvid, aid: m.id, title: m.title, cover: dead ? '' : m.cover, duration: m.duration, view: m.cnt_info?.play, danmaku: m.cnt_info?.danmaku, pubdate: m.pubtime, author: m.upper?.mid ? { mid: m.upper.mid, name: m.upper.name } : undefined, badge: dead ? '已失效' : undefined, dead }
}

export function FavoriteFolder({ mid, self, id }: { mid: number; self: boolean; id: number }) {
  const [order, setOrder] = useState('mtime')
  const [keyword, setKeyword] = useState('')
  const info = useQuery({ queryKey: ['space', 'folder', id], queryFn: () => api.get(A + '/x/v3/fav/folder/info', { media_id: id }) }).data
  const page = async (pn: number) => {
    const d = await api.get(A + '/x/v3/fav/resource/list', { media_id: id, pn, ps: 40, keyword, order, type: 0, tid: 0, platform: 'web' })
    // 只放普通视频；番剧、音频等在收藏页里看
    return { items: ((d?.medias ?? []) as any[]).filter((m) => m.type === 2).map(media), more: !!d?.has_more }
  }
  const q = usePaged(['space', 'folder-items', id, order, keyword], page)
  // 整页都被过滤掉时接着取
  if (!q.items.length && q.hasNextPage && !q.isFetchingNextPage && !q.isFetchNextPageError) void q.fetchNextPage()
  const [busy, setBusy] = useState(false)
  const all = async () => {
    setBusy(true)
    const out: VideoItem[] = []
    try { for (let pn = 1, more = true; more; pn++) { const d = await page(pn); out.push(...d.items.filter((v) => !v.dead)); more = d.more } } catch (e) { toastError(e) }
    setBusy(false)
    // 中途断了就放已经取到的
    if (out.length) void playAll(out)
  }
  return <>
    <div className={s.listHead}>
      <IconButton label="全部收藏夹" onClick={() => upTo(mid, 'fav')}><ArrowLeft size={18} /></IconButton>
      <div className={s.listTitle}>{info ? <h2 className="clamp1">{info.title}</h2> : <Skeleton w={200} h={22} />}<p className="clamp1">收藏夹　<span className="num">{info?.media_count ?? '-'} 个内容</span>{info?.intro && `　${info.intro}`}</p></div>
      <Grow />
      <SearchInput className={s.search} placeholder="在这个收藏夹里搜索" onSearch={setKeyword} />
      <Segmented<string> value={order} options={[{ value: 'mtime', label: '最近收藏' }, { value: 'view', label: '最多播放' }, { value: 'pubtime', label: '最新投稿' }]} onChange={setOrder} />
      {self && <Button onClick={() => nav.go('library', { tab: 'fav', folder: id })}>管理</Button>}
      <Button kind="primary" icon={<Play size={15} fill="currentColor" />} busy={busy} disabled={!q.items.some((v) => !v.dead)} onClick={() => void all()}>播放全部</Button>
    </div>
    {q.error && !q.items.length ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <>
      <VideoGrid items={q.items} loading={q.isPending ? 12 : 0} />
      {!q.isPending && !q.items.length && !q.hasNextPage ? <Empty title={keyword ? `没有找到“${keyword}”` : '这个收藏夹里没有视频'} />
        : !q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} />}
    </>}
  </>
}
