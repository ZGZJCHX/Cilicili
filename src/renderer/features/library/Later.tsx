import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Ellipsis, FolderInput, Play, Trash2, X } from 'lucide-react'
import { A, api } from '@/lib/api'
import { useMe } from '@/lib/me'
import { nav } from '@/lib/nav'
import type { VideoItem } from '@/lib/types'
import { Button, Empty, ErrorState, Grow, IconButton, LoadMore, Page, SearchInput, Segmented, Select, VideoCard, VideoGrid, confirm, openMenu, toast, toastError } from '@/ui'
import { ActionBar, Cell, Grid, Head, SelectButton, useSelection } from './parts'
import { playAll } from './queue'
import { removeNow, removeUndoable, useHidden, type Removal } from './store'
import { FolderPicker, refreshFolders } from './folders'
import s from './library.module.css'

export interface LaterItem {
  aid: number; bvid: string; cid: number; title: string; pic: string; duration: number; progress: number
  owner?: { mid: number; name: string; face?: string }; stat?: { view?: number; vv?: number; danmaku?: number }; pgc_label?: string; bangumi?: { epid: number }
}
type Sort = 'new' | 'old' | 'short'
const SORTS: { value: Sort; label: string }[] = [{ value: 'new', label: '最近添加' }, { value: 'old', label: '最早添加' }, { value: 'short', label: '时长从短到长' }]
const CACHE = ['library', 'later']
const watched = (i: LaterItem) => i.progress === -1
const long = (sec: number) => { const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60); return h ? `${h}小时${m}分` : `${m}分钟` }

export function Later() {
  const me = useMe()
  const [sort, setSort] = useState<Sort>('new'), [only, setOnly] = useState<'all' | 'unseen'>('all'), [q, setQ] = useState(''), [shown, setShown] = useState(60)
  const [target, setTarget] = useState<'copy' | 'move' | null>(null)
  const qc = useQueryClient(), hidden = useHidden((x) => x.keys)
  const query = useQuery({
    queryKey: CACHE,
    queryFn: async () => ((await api.get(A + '/x/v2/history/toview/web'))?.list ?? []).filter((i: LaterItem) => i.aid > 0) as LaterItem[],
  })
  const all = (query.data ?? []).filter((i) => !hidden.has('l:' + i.aid))
  let list = all.filter((i) => (only === 'all' || !watched(i)) && (!q || `${i.title} ${i.owner?.name ?? ''}`.toLowerCase().includes(q.toLowerCase())))
  if (sort === 'old') list = [...list].reverse()
  if (sort === 'short') list = [...list].sort((a, b) => a.duration - b.duration)
  const total = list.reduce((n, i) => n + i.duration, 0)
  const left = list.reduce((n, i) => n + (watched(i) ? 0 : Math.max(0, i.duration - (i.progress || 0))), 0)
  const seen = all.filter(watched).length
  const sel = useSelection(list.map((i) => String(i.aid)))

  const video = (i: LaterItem): VideoItem => ({
    key: String(i.aid), bvid: i.bvid, aid: i.aid, cid: i.cid, title: i.title, cover: i.pic, duration: i.duration, progress: i.progress || undefined,
    author: i.owner?.name ? i.owner : undefined, view: i.stat?.view ?? i.stat?.vv, danmaku: i.stat?.danmaku, badge: i.pgc_label,
    // 给了 route，卡片就不再显示"稍后再看"
    route: i.bangumi ? { name: 'season', params: { epId: i.bangumi.epid } } : { name: 'video', params: { bvid: i.bvid, cid: i.cid || undefined } },
  })
  const removal = (aids: string[]): Removal => ({
    keys: aids.map((a) => 'l:' + a), cache: CACHE,
    commit: () => api.post(A + '/x/v2/history/toview/v2/dels', undefined, { multipart: { resources: aids.join(',') } }),
    prune: (d: LaterItem[]) => d.filter((i) => !aids.includes(String(i.aid))),
  })
  const removeOne = (i: LaterItem) => removeUndoable('已移除', removal([String(i.aid)]))
  const removeSelected = () => { const aids = sel.picked; sel.exit(); removeUndoable(`已移除 ${aids.length} 个视频`, removal(aids)) }
  const clean = async (type: 0 | 1 | 2, title: string, ok: string) => {
    if (!(await confirm({ title, body: type === 0 ? '清空后无法恢复。' : undefined, ok, danger: true }))) return
    try {
      await api.post(A + '/x/v2/history/toview/clear', undefined, { multipart: { clean_type: type } })
      await qc.invalidateQueries({ queryKey: CACHE }); toast(ok === '清空' ? '已清空' : '已清理')
    } catch (e) { toastError(e) }
  }
  const sendTo = async (mediaId: number, name: string) => {
    const kind = target!, aids = sel.picked
    setTarget(null)
    try {
      await api.post(A + `/x/v2/history/toview/${kind}`, undefined, { multipart: { resources: aids.join(','), tar_media_id: mediaId } })
      sel.exit(); toast(`已${kind === 'copy' ? '复制' : '移动'}到「${name}」`); void refreshFolders()
      if (kind === 'move') await qc.invalidateQueries({ queryKey: CACHE })
    } catch (e) { toastError(e) }
  }
  // 播放全部从第一个没看完的开始
  const play = () => { const u = list.filter((i) => !watched(i)); playAll((u.length ? u : list).map((i) => ({ bvid: i.bvid, aid: i.aid, cid: i.cid, title: i.title, cover: i.pic, author: i.owner?.name, duration: i.duration }))) }

  if (me && !me.isLogin) return <Page><Empty title="登录后才能看稍后再看"><Button kind="primary" onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></Empty></Page>
  return <>
    <Page>
      {(query.isPending || !!all.length) && <Head>
        <Button kind="primary" icon={<Play size={16} fill="currentColor" />} disabled={!list.length} onClick={play}>全部播放</Button>
        <Segmented value={only} options={[{ value: 'all', label: '全部' }, { value: 'unseen', label: '未看完' }]} onChange={(v) => setOnly(v)} />
        <Select value={sort} options={SORTS} onChange={(v) => setSort(v)} />
        <SearchInput className={s.search} placeholder="搜索稍后再看" defaultValue={q} onSearch={setQ} live />
        {!!list.length && <span className={s.sum}><span className="num">{list.length}</span> 个视频，共 <span className="num">{long(total)}</span>{left < total && <>，还剩 <span className="num">{long(left)}</span></>}</span>}
        <Grow />
        <Button kind="ghost" disabled={!seen} onClick={() => clean(2, `清理 ${seen} 个已看完的视频？`, '清理')}>清理已看完</Button>
        <IconButton label="更多" onClick={(e) => openMenu(e.currentTarget, [
          { label: '清除失效视频', onClick: () => clean(1, '清除列表里的失效视频？', '清除') },
          { label: '清空稍后再看', danger: true, disabled: !all.length, onClick: () => clean(0, '清空稍后再看？', '清空') },
        ])}><Ellipsis size={16} /></IconButton>
        <SelectButton sel={sel} />
      </Head>}
      {query.isPending ? <VideoGrid items={[]} loading={10} />
        : query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} />
        : !list.length ? (all.length
          ? <Empty title={q ? '没有匹配的视频' : '都看完了'}><p>{q ? '换个关键词试试。' : '切到"全部"可以看到已看完的视频。'}</p></Empty>
          : <Empty title="稍后再看是空的"><p>在任意视频卡片上点时钟图标，就能加到这里。</p><Button onClick={() => nav.go('home')}>去首页看看</Button></Empty>)
        : <>
          <Grid min={272}>{list.slice(0, shown).map((i) => <Cell key={i.aid} sel={sel} id={String(i.aid)} label={i.title} dim={watched(i)}>
            <div className={s.removable}>
              <VideoCard v={video(i)} menu={[{ label: '复制 BV 号', icon: <Copy size={16} />, onClick: () => window.bili.clipboard.writeText(i.bvid).then(() => toast('已复制 ' + i.bvid)) }, { label: '移除', icon: <Trash2 size={16} />, onClick: () => removeOne(i) }]} />
              {!sel.active && <button type="button" className={s.x} aria-label={'移除 ' + i.title} title="移除" onClick={() => removeOne(i)}><X size={16} /></button>}
            </div>
          </Cell>)}</Grid>
          <LoadMore more={shown < list.length} busy={false} onLoad={() => setShown((n) => n + 60)} endText="" />
        </>}
    </Page>
    <ActionBar sel={sel}>
      <Button small icon={<Copy size={14} />} onClick={() => setTarget('copy')}>复制到收藏夹</Button>
      <Button small icon={<FolderInput size={14} />} onClick={() => setTarget('move')}>移到收藏夹</Button>
      <Button small kind="danger" icon={<Trash2 size={14} />} onClick={removeSelected}>移除</Button>
    </ActionBar>
    <FolderPicker title={target && (target === 'copy' ? '复制到' : '移到')} onClose={() => setTarget(null)} onPick={(f) => sendTo(f.id, f.title)} />
  </>
}
