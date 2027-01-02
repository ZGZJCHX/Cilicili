import { useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Copy, Ellipsis, FolderInput, Layers, Lock, Pencil, Play, Plus, Star, Trash2, VideoOff, X } from 'lucide-react'
import { A, api } from '@/lib/api'
import { useMe } from '@/lib/me'
import { nav } from '@/lib/nav'
import { queryClient } from '@/lib/query'
import { count } from '@/lib/format'
import type { VideoItem } from '@/lib/types'
import { Button, Empty, ErrorState, Grow, IconButton, Img, LoadMore, Page, SearchInput, Segmented, Select, Skeleton, VideoCard, VideoGrid, confirm, openMenu, toast, toastError } from '@/ui'
import { ActionBar, Cell, Grid, Head, SelectButton, useSelection } from './parts'
import { playAll, type QueueItem } from './queue'
import { chunk, removeNow, removeUndoable, useHidden, type Removal } from './store'
import { FolderForm, FolderPicker, isDefault, isPrivate, refreshFolders, useFolders, type Folder } from './folders'
import s from './library.module.css'

interface Media {
  id: number; type: number; title: string; cover: string; duration: number; page: number; attr: number
  upper: { mid: number; name: string; face?: string }; cnt_info: { play: number; danmaku: number }
  bvid: string; pubtime: number; fav_time?: number; ugc?: { first_cid: number } | null
}
type Order = 'mtime' | 'view' | 'pubtime'
const ORDERS: { value: Order; label: string }[] = [{ value: 'mtime', label: '最近收藏' }, { value: 'view', label: '播放最多' }, { value: 'pubtime', label: '最新投稿' }]
const ZONES = [[0, '全部分区'], [1, '动画'], [13, '番剧'], [167, '国创'], [3, '音乐'], [129, '舞蹈'], [4, '游戏'], [36, '知识'], [188, '科技'], [234, '运动'], [223, '汽车'], [160, '生活'], [211, '美食'], [217, '动物圈'], [119, '鬼畜'], [155, '时尚'], [5, '娱乐'], [181, '影视']].map(([value, label]) => ({ value: value as number, label: label as string }))
const res = (m: Media) => `${m.id}:${m.type}`
const invalid = (m: Media) => m.attr !== 0
const queueOf = (list: Media[]): QueueItem[] => list.filter((m) => !invalid(m) && (m.type ?? 2) === 2).map((m) => ({ bvid: m.bvid, aid: m.id, cid: m.ugc?.first_cid ?? 0, title: m.title, cover: m.cover, author: m.upper?.name, duration: m.duration }))
function video(m: Media, when: number): VideoItem {
  const v: VideoItem = { key: res(m), bvid: m.bvid, aid: m.id, cid: m.ugc?.first_cid, title: m.title, cover: m.cover, duration: m.duration, author: m.upper, view: m.cnt_info?.play, danmaku: m.cnt_info?.danmaku, pubdate: when }
  if (m.type === 12) return { ...v, badge: '音频', route: { name: 'web', params: { url: `https://www.bilibili.com/audio/au${m.id}`, title: m.title } } }
  if (m.type === 21) return { ...v, badge: '合集', route: { name: 'web', params: { url: `https://space.bilibili.com/${m.upper.mid}/lists/${m.id}?type=season`, title: m.title } } }
  return { ...v, badge: m.page > 1 ? `${m.page}P` : undefined }
}

export function Fav({ folder }: { folder?: number }) {
  const me = useMe(), mine = useFolders()
  const collected = useInfiniteQuery({
    queryKey: ['library', 'collected', me?.mid], enabled: !!me?.mid, initialPageParam: 1,
    queryFn: ({ pageParam }) => api.get(A + '/x/v3/fav/folder/collected/list', { up_mid: me!.mid, pn: pageParam, ps: 20, platform: 'web' }),
    getNextPageParam: (p: any, _, pn) => (p?.has_more ? pn + 1 : undefined),
  })
  const subs: Folder[] = collected.data?.pages.flatMap((p: any) => p?.list ?? []) ?? []
  const current = folder ?? mine.data?.[0]?.id
  const own = mine.data?.find((f) => f.id === current)
  const sub = own ? undefined : subs.find((f) => f.id === current)
  const [creating, setCreating] = useState(false)
  const open = (id: number) => nav.replace('library', { tab: 'fav', folder: id })
  // 没封面的合集，B 站会给一张很浅的默认图
  const row = (f: Folder, isSub: boolean) => <button key={f.id} type="button" className={s.folder} aria-current={f.id === current || undefined} onClick={() => open(f.id)}>
    {f.cover && !f.cover.includes('viedeo_material_default') ? <Img src={f.cover} w={48} h={32} className={s.thumb} /> : <span className={s.thumb}>{f.type === 21 ? <Layers size={16} /> : <Star size={16} />}</span>}
    <span><span className="clamp1">{f.title}</span><small className="clamp1">{f.media_count} 个内容{isSub && f.upper?.name ? ` · ${f.upper.name}` : ''}{!isSub && isPrivate(f) && <Lock size={11} aria-label="仅自己可见" />}</small></span>
  </button>

  if (me && !me.isLogin) return <Page><Empty title="登录后才能看收藏"><Button kind="primary" onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></Empty></Page>
  return <>
    <Page>
      <div className={s.fav}>
        <nav data-picks="" className={s.folders} aria-label="收藏夹">
          <h4>我创建的<IconButton small label="新建收藏夹" onClick={() => setCreating(true)}><Plus size={16} /></IconButton></h4>
          {mine.isPending && Array.from({ length: 5 }, (_, i) => <Skeleton key={i} h={44} style={{ marginBottom: 6, borderRadius: 'var(--r-in)' }} />)}
          {mine.isError && <Button small onClick={() => mine.refetch()}>重新加载</Button>}
          {mine.data?.map((f) => row(f, false))}
          {!!subs.length && <h4>收藏的合集<small className="num">{(collected.data?.pages[0] as any)?.count}</small></h4>}
          {subs.map((f) => row(f, true))}
          {collected.hasNextPage && <Button small kind="ghost" busy={collected.isFetchingNextPage} onClick={() => collected.fetchNextPage()}>显示更多</Button>}
        </nav>
        <div className={s.favmain}>
          {!current ? (mine.isError ? <ErrorState error={mine.error} onRetry={() => mine.refetch()} /> : <VideoGrid items={[]} loading={9} min={216} />)
            : sub?.type === 21 ? <Season key={current} folder={sub} /> : <Contents key={current} id={current} own={own} sub={sub} />}
        </div>
      </div>
    </Page>
    <FolderForm folder={creating ? null : undefined} onClose={() => setCreating(false)} onCreated={(f) => open(f.id)} />
  </>
}

function Info({ cover, title, meta, intro, children }: { cover?: string; title?: string; meta: string; intro?: string; children: React.ReactNode }) {
  return <div className={s.info}>
    <Img src={cover} w={160} h={90} className={s.infocover} eager />
    <div>
      {title ? <h2 className="clamp1" title={title}>{title}</h2> : <Skeleton w={200} h={22} />}
      <p className="clamp1">{meta}{intro ? `　${intro}` : ''}</p>
      <div className={s.infoact}>{children}</div>
    </div>
  </div>
}

/** 自己或别人的收藏夹 */
function Contents({ id, own, sub }: { id: number; own?: Folder; sub?: Folder }) {
  const me = useMe(), hidden = useHidden((x) => x.keys)
  const [q, setQ] = useState(''), [scope, setScope] = useState(0), [order, setOrder] = useState<Order>('mtime'), [tid, setTid] = useState(0)
  const [target, setTarget] = useState<{ kind: 'copy' | 'move'; items: Media[] } | null>(null), [editing, setEditing] = useState(false)
  const info = useQuery({ queryKey: ['library', 'folders', 'info', id], queryFn: () => api.get<Folder>(A + '/x/v3/fav/folder/info', { media_id: id }) })
  const f = own ?? info.data
  const everywhere = !!q && scope === 1
  const CACHE = ['library', 'fav', id]
  const load = (pn: number) => api.get(A + '/x/v3/fav/resource/list', { media_id: id, pn, ps: 36, keyword: q || undefined, order, type: everywhere ? 1 : 0, tid, platform: 'web' })
  const query = useInfiniteQuery({
    queryKey: [...CACHE, q, everywhere, order, tid], initialPageParam: 1,
    queryFn: ({ pageParam }) => load(pageParam),
    getNextPageParam: (p: any, _, pn) => (p?.has_more ? pn + 1 : undefined),
  })
  const seen = new Set<string>()
  const list: Media[] = (query.data?.pages.flatMap((p: any) => p?.medias ?? []) ?? []).filter((m: Media) => !hidden.has(`f:${id}:${res(m)}`) && !seen.has(res(m)) && seen.add(res(m)))
  const bad = list.filter(invalid).length
  const sel = useSelection(list.map(res))
  const picked = () => list.filter((m) => sel.has(res(m)))
  // 搜全部收藏夹时条目来自不同夹，不能按本夹移动/取消
  const editable = !!own && !everywhere

  const removal = (items: Media[]): Removal => {
    const ids = items.map(res)
    return {
      keys: ids.map((r) => `f:${id}:${r}`), cache: CACHE,
      commit: async () => { for (const c of chunk(ids, 40)) await api.post(A + '/x/v3/fav/resource/batch-del', { resources: c.join(','), media_id: id, platform: 'web' }); void refreshFolders() },
      prune: (p) => ({ ...p, medias: p?.medias?.filter((m: Media) => !ids.includes(res(m))) ?? null }),
    }
  }
  const unfavSelected = async () => {
    const items = picked()
    if (!(await confirm({ title: `取消收藏这 ${items.length} 个内容？`, ok: '取消收藏', danger: true }))) return
    sel.exit(); if (await removeNow(removal(items))) toast('已取消收藏')
  }
  const transfer = async (to: Folder) => {
    const { kind, items } = target!
    setTarget(null)
    try {
      for (const c of chunk(items.map(res), 40)) await api.post(A + `/x/v3/fav/resource/${kind}`, { resources: c.join(','), src_media_id: id, tar_media_id: to.id, mid: me!.mid, platform: 'web' })
      sel.exit(); toast(`已${kind === 'copy' ? '复制' : '移动'}到「${to.title}」`)
      void refreshFolders(); void queryClient.invalidateQueries({ queryKey: ['library', 'fav', to.id] })
      if (kind === 'move') await queryClient.invalidateQueries({ queryKey: CACHE })
    } catch (e) { toastError(e) }
  }
  const cleanInvalid = async () => {
    if (!(await confirm({ title: '清除这个收藏夹里的失效内容？', body: '已失效的视频会从收藏夹移除。', ok: '清除', danger: true }))) return
    try { await api.post(A + '/x/v3/fav/resource/clean', { media_id: id, platform: 'web' }); await queryClient.invalidateQueries({ queryKey: CACHE }); void refreshFolders(); toast('已清除失效内容') } catch (e) { toastError(e) }
  }
  const remove = async () => {
    if (!(await confirm({ title: `删除收藏夹「${f!.title}」？`, body: `里面的 ${f!.media_count} 个收藏会一起删掉，无法恢复。`, ok: '删除', danger: true }))) return
    try { await api.post(A + '/x/v3/fav/folder/del', undefined, { multipart: { media_ids: String(id), platform: 'web' } }); nav.replace('library', { tab: 'fav' }); void refreshFolders(); toast('已删除收藏夹') } catch (e) { toastError(e) }
  }
  const unsubscribe = async () => {
    if (!(await confirm({ title: `取消订阅「${f?.title}」？`, ok: '取消订阅', danger: true }))) return
    try { await api.post(A + '/x/v3/fav/folder/unfav', undefined, { params: { media_id: id }, csrf: 'query' }); nav.replace('library', { tab: 'fav' }); void queryClient.invalidateQueries({ queryKey: ['library', 'collected'] }); toast('已取消订阅') } catch (e) { toastError(e) }
  }
  const play = () => {
    let pn = query.data!.pages.length, more = query.hasNextPage
    playAll(queueOf(list), async () => { if (!more) return null; const d = await load(++pn); more = !!d?.has_more; return queueOf(d?.medias ?? []) })
  }

  return <>
    <Info cover={f?.cover} title={f?.title} intro={f?.intro} meta={f ? [`${f.media_count} 个内容`, own ? (isPrivate(f) ? '仅自己可见' : '公开') : f.upper?.name].filter(Boolean).join(' · ') : ''}>
      <Button small kind="primary" icon={<Play size={14} fill="currentColor" />} disabled={!list.length} onClick={play}>播放全部</Button>
      {own && f && <>
        <Button small icon={<Pencil size={14} />} onClick={() => setEditing(true)}>编辑</Button>
        <IconButton small label="更多" onClick={(e) => openMenu(e.currentTarget, [
          { label: '清除失效内容', icon: <VideoOff size={16} />, onClick: cleanInvalid },
          { label: isDefault(f) ? '默认收藏夹不能删除' : '删除收藏夹', icon: <Trash2 size={16} />, danger: true, disabled: isDefault(f), onClick: remove },
        ])}><Ellipsis size={16} /></IconButton>
      </>}
      {sub && <Button small onClick={unsubscribe}>取消订阅</Button>}
    </Info>
    <div className={s.tools}>
      <SearchInput className={s.search} placeholder="搜索收藏" onSearch={setQ} live />
      {!!q && own && <Segmented value={scope} options={[{ value: 0, label: '本收藏夹' }, { value: 1, label: '全部收藏夹' }]} onChange={(v) => { sel.exit(); setScope(v) }} />}
      <Select value={order} options={ORDERS} onChange={(v) => setOrder(v)} />
      <Select value={tid} options={ZONES} onChange={(v) => setTid(v)} />
      <Grow />
      {!!bad && editable && <Button kind="ghost" icon={<VideoOff size={16} />} onClick={cleanInvalid}>清理 {bad} 个失效内容</Button>}
      <SelectButton sel={sel} />
    </div>
    {query.isPending ? <VideoGrid items={[]} loading={9} min={216} />
      : query.isError && !list.length ? <ErrorState error={query.error} onRetry={() => query.refetch()} />
      : !list.length && !query.hasNextPage ? <Empty title={q || tid ? '没有找到匹配的内容' : '这个收藏夹是空的'}><p>{q || tid ? '换个关键词或分区试试。' : '在视频页点收藏，就能放到这里。'}</p></Empty>
      : <>
        <Grid min={216}>{list.map((m) => <Cell key={res(m)} sel={sel} id={res(m)} label={m.title}>
          {invalid(m)
            ? <div className={s.dead}><div><VideoOff size={28} /></div><h3>已失效视频</h3><p><span className="clamp1">{m.upper?.name}</span>{editable && !sel.active && <Button small kind="ghost" icon={<X size={14} />} onClick={() => removeUndoable('已移除', removal([m]))}>移除</Button>}</p></div>
            : <VideoCard v={video(m, order === 'pubtime' ? m.pubtime : (m.fav_time ?? m.pubtime))} menu={editable ? [
              { label: '移到…', icon: <FolderInput size={16} />, onClick: () => setTarget({ kind: 'move', items: [m] }) },
              { label: '复制到…', icon: <Copy size={16} />, onClick: () => setTarget({ kind: 'copy', items: [m] }) },
              { label: '取消收藏', icon: <Trash2 size={16} />, danger: true, onClick: () => removeUndoable('已取消收藏', removal([m])) },
            ] : undefined} />}
        </Cell>)}</Grid>
        <LoadMore more={query.hasNextPage} busy={query.isFetchingNextPage} error={query.isError ? query.error : undefined} onLoad={() => query.fetchNextPage()} />
      </>}
    <ActionBar sel={sel}>
      <Button small icon={<Copy size={14} />} onClick={() => setTarget({ kind: 'copy', items: picked() })}>复制到</Button>
      {editable && <>
        <Button small icon={<FolderInput size={14} />} onClick={() => setTarget({ kind: 'move', items: picked() })}>移到</Button>
        <Button small kind="danger" icon={<Trash2 size={14} />} onClick={unfavSelected}>取消收藏</Button>
      </>}
    </ActionBar>
    <FolderPicker title={target && (target.kind === 'copy' ? '复制到' : '移到')} exclude={id} onClose={() => setTarget(null)} onPick={transfer} />
    <FolderForm folder={editing && f ? { ...f, intro: info.data?.intro ?? f.intro } : undefined} onClose={() => { setEditing(false); void info.refetch() }} />
  </>
}

/** 订阅的 UP 主合集：接口一次给全部，本地搜索排序 */
function Season({ folder }: { folder: Folder }) {
  const [q, setQ] = useState(''), [order, setOrder] = useState<'default' | 'view' | 'pubtime'>('default'), [shown, setShown] = useState(48)
  const query = useQuery({ queryKey: ['library', 'season', folder.id], queryFn: () => api.get(A + '/x/space/fav/season/list', { season_id: folder.id, pn: 1, ps: 20, platform: 'web' }) })
  let list: Media[] = ((query.data?.medias ?? []) as Media[]).filter((m) => !q || m.title.toLowerCase().includes(q.toLowerCase()))
  if (order === 'view') list = [...list].sort((a, b) => b.cnt_info.play - a.cnt_info.play)
  if (order === 'pubtime') list = [...list].sort((a, b) => b.pubtime - a.pubtime)
  const info = query.data?.info
  const unsubscribe = async () => {
    if (!(await confirm({ title: `取消订阅合集「${folder.title}」？`, ok: '取消订阅', danger: true }))) return
    try { await api.post(A + '/x/v3/fav/season/unfav', undefined, { params: { season_id: folder.id, platform: 'web' }, csrf: 'query' }); nav.replace('library', { tab: 'fav' }); void queryClient.invalidateQueries({ queryKey: ['library', 'collected'] }); toast('已取消订阅') } catch (e) { toastError(e) }
  }
  // 合集接口不给 cid，由队列在轮到时补查
  const play = () => playAll(list.map((m) => ({ bvid: m.bvid, aid: m.id, cid: 0, title: m.title, cover: m.cover, author: m.upper?.name, duration: m.duration })))
  return <>
    <Info cover={info?.cover ?? folder.cover} title={folder.title} intro={info?.intro} meta={['合集', `${folder.media_count} 个视频`, folder.upper?.name, info && `${count(info.cnt_info.play)}播放`].filter(Boolean).join(' · ')}>
      <Button small kind="primary" icon={<Play size={14} fill="currentColor" />} disabled={!list.length} onClick={play}>播放全部</Button>
      <Button small onClick={() => folder.mid && nav.go('space', { mid: folder.mid })}>UP 主页</Button>
      <Button small onClick={unsubscribe}>取消订阅</Button>
    </Info>
    <div className={s.tools}>
      <SearchInput className={s.search} placeholder="搜索合集内的视频" onSearch={setQ} live />
      <Select value={order} options={[{ value: 'default', label: '合集顺序' }, { value: 'view', label: '播放最多' }, { value: 'pubtime', label: '最新投稿' }]} onChange={(v) => setOrder(v)} />
    </div>
    {query.isPending ? <VideoGrid items={[]} loading={9} min={216} />
      : query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} />
      : !list.length ? <Empty title={q ? '没有匹配的视频' : '合集里没有视频'} />
      : <>
        <Grid min={216}>{list.slice(0, shown).map((m) => <VideoCard key={m.id} v={{ ...video({ ...m, attr: 0, type: 2, page: 1 }, m.pubtime), cid: undefined }} />)}</Grid>
        <LoadMore more={shown < list.length} busy={false} onLoad={() => setShown((n) => n + 48)} />
      </>}
  </>
}
