import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ArrowUpToLine, ExternalLink, Plus, X } from 'lucide-react'
import { Button, Dialog, Empty, ErrorState, IconButton, Img, SearchInput, Skeleton, confirm, cx, toast, toastError, hang } from '@/ui'
import { duration } from '@/lib/format'
import { nav } from '@/lib/nav'
import { M, REF, api, mget, queryClient, useRefreshOnShow, webPage } from './data'
import s from './manage.module.css'

const MANAGE = 'https://member.bilibili.com/platform/upload-manager/ep'
/** 合集写接口都是 JSON，csrf 放在查询串里 */
const write = (path: string, json: unknown) => api.post(M + '/x2/creative/web/season/' + path, undefined, { ...REF, json, csrf: 'query' })

export function Seasons({ tabs }: { tabs: ReactNode }) {
  return <><div className={s.bar}>{tabs}</div><List /></>
}

function List() {
  useRefreshOnShow('seasons')
  const q = useQuery({
    queryKey: ['cm', 'seasons'],
    queryFn: async () => {
      const all: any[] = []
      for (let pn = 1; pn <= 10; pn++) {
        const d = await mget('/x2/creative/web/seasons', { pn, ps: 30, order: 'mtime', sort: 'desc', draft: 1 })
        all.push(...(d?.seasons ?? []))
        if (!d?.seasons?.length || all.length >= d.total) break
      }
      return all
    },
  })
  const [picked, setPicked] = useState<number>()
  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  if (q.isPending) return <div className={s.seasons}><div className={s.list}>{[0, 1, 2].map((i) => <Skeleton key={i} h={72} style={{ borderRadius: 'var(--r-in)' }} />)}</div><Skeleton h={320} style={{ borderRadius: 'var(--r-in)' }} /></div>
  if (!q.data!.length) return <Empty title="还没有合集"><p>把同一系列的视频串起来，看完接着放下一个。</p><Button kind="primary" onClick={() => webPage(MANAGE, '新建合集')}>新建合集</Button></Empty>
  const cur = q.data!.find((x) => x.season.id === picked) ?? q.data![0]
  return <div className={s.seasons}>
    <div data-picks="" className={s.list}>
      {q.data!.map((x) => <button key={x.season.id} type="button" className={s.season} aria-current={x === cur || undefined} onClick={() => setPicked(x.season.id)}>
        <Img src={x.season.cover} w={112} h={63} className={s.thumb} />
        <span className={s.itemText}><b className={cx('clamp2', hang(x.season.title))}>{x.season.title}</b><span>{x.season.isEnd ? '已完结' : '更新中'}</span></span>
      </button>)}
      <Button small kind="ghost" icon={<Plus size={16} />} onClick={() => webPage(MANAGE, '管理合集')}>新建合集</Button>
    </div>
    <Detail key={cur.season.id} item={cur} />
  </div>
}

function Detail({ item }: { item: any }) {
  const { season } = item
  const sections: any[] = item.sections?.sections ?? []
  const [sid, setSid] = useState<number>(sections[0]?.id)
  const key = ['cm', 'section', sid]
  const q = useQuery({ queryKey: key, enabled: !!sid, queryFn: () => mget('/x2/creative/web/season/section', { id: sid }) })
  const eps: any[] = q.data?.episodes ?? []
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const reload = () => queryClient.invalidateQueries({ queryKey: key })

  const move = async (from: number, to: number) => {
    const next = [...eps]; next.splice(to, 0, ...next.splice(from, 1))
    const before = queryClient.getQueryData(key)
    queryClient.setQueryData(key, (d: any) => ({ ...d, episodes: next }))
    setBusy(true)
    try {
      await write('section/edit', { section: { id: sid, type: q.data.section?.type ?? 1, seasonId: season.id, title: q.data.section?.title ?? '正片' }, sorts: next.map((e, i) => ({ id: e.id, sort: i + 1 })) })
    } catch (e) { queryClient.setQueryData(key, before); toastError(e) } finally { setBusy(false) }
  }
  const remove = async (e: any) => {
    if (!(await confirm({ title: '移出合集？', body: `“${e.title}”只是从这个合集移出，稿件本身保留。`, ok: '移出', danger: true }))) return
    try { await api.post(M + '/x2/creative/web/season/section/episode/del', { id: e.id }, REF); toast('已移出合集'); void reload() } catch (err) { toastError(err) }
  }

  return <section className={s.detail}>
    <header>
      <div className={s.itemText}><h2 className="clamp2">{season.title}</h2><span className="clamp2">{season.desc || '没有简介'}</span></div>
      <Button small kind="ghost" icon={<ExternalLink size={16} />} onClick={() => webPage(MANAGE, '管理合集')}>改标题和封面</Button>
      <Button small kind="primary" icon={<Plus size={16} />} disabled={!sid} onClick={() => setAdding(true)}>加入稿件</Button>
    </header>
    {sections.length > 1 && <div data-picks="" className={s.chips}>{sections.map((x) => <button key={x.id} type="button" aria-pressed={x.id === sid} onClick={() => setSid(x.id)}>{x.title}</button>)}</div>}
    {q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : sid && q.isPending ? <div className={s.list}>{[0, 1, 2].map((i) => <Skeleton key={i} h={60} style={{ borderRadius: 'var(--r-in)' }} />)}</div>
      : !eps.length ? <Empty title="这个合集还是空的"><p>点“加入稿件”把已发布的视频放进来。</p></Empty>
      : <ol className={s.eps}>{eps.map((e, i) => <li key={e.id}>
        <span className={cx(s.no, 'num')}>{i + 1}</span>
        <button type="button" className={s.itemText} onClick={() => e.bvid && nav.go('video', { bvid: e.bvid })}><b className={cx('clamp1', hang(e.title))}>{e.title}</b><span className="num">{[e.bvid, e.page?.duration && duration(e.page.duration)].filter(Boolean).join('　')}</span></button>
        <IconButton small label="移到最前" disabled={busy || i === 0} onClick={() => void move(i, 0)}><ArrowUpToLine size={16} /></IconButton>
        <IconButton small label="上移" disabled={busy || i === 0} onClick={() => void move(i, i - 1)}><ArrowUp size={16} /></IconButton>
        <IconButton small label="下移" disabled={busy || i === eps.length - 1} onClick={() => void move(i, i + 1)}><ArrowDown size={16} /></IconButton>
        <IconButton small label="移出合集" onClick={() => void remove(e)}><X size={16} /></IconButton>
      </li>)}</ol>}
    {adding && <AddDialog sid={sid} has={new Set(eps.map((e) => e.aid))} onClose={() => setAdding(false)} onDone={reload} />}
  </section>
}

function AddDialog({ sid, has, onClose, onDone }: { sid: number; has: Set<number>; onClose(): void; onDone(): void }) {
  const [keyword, setKeyword] = useState('')
  const [picked, setPicked] = useState<any[]>([])
  const [busy, setBusy] = useState(false)
  const q = useQuery({ queryKey: ['cm', 'pick', keyword], queryFn: () => mget('/x/web/archives', { status: 'pubed', pn: 1, ps: 50, keyword: keyword || undefined }) })
  const list: any[] = q.data?.arc_audits ?? []
  useEffect(() => () => queryClient.removeQueries({ queryKey: ['cm', 'pick'] }), [])
  const add = async () => {
    setBusy(true)
    try {
      const episodes = await Promise.all(picked.map(async (v) => {
        const d = await mget('/x/web/archive/videos', { aid: v.aid })
        return { title: v.title, aid: v.aid, cid: d.videos[0].cid, charging_pay: 0, member_first: 0 }
      }))
      await write('section/episodes/add', { sectionId: sid, episodes })
      toast(`已加入 ${episodes.length} 个稿件`); onDone(); onClose()
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  return <Dialog open title="加入稿件" width={620} onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" busy={busy} disabled={!picked.length} onClick={() => void add()}>{picked.length ? `加入 ${picked.length} 个` : '加入'}</Button></>}>
    <SearchInput live placeholder="搜索已发布的稿件" onSearch={setKeyword} />
    <div className={s.pick}>
      {q.isPending ? [0, 1, 2].map((i) => <Skeleton key={i} h={72} style={{ borderRadius: 'var(--r-in)' }} />) : q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !list.length ? <Empty title="没有可加入的稿件" /> : list.map(({ Archive: a }) => {
        const inside = has.has(a.aid), on = picked.some((p) => p.aid === a.aid)
        return <label key={a.aid} data-off={inside || undefined}>
          <input type="checkbox" disabled={inside} checked={inside || on} onChange={() => setPicked((p) => (on ? p.filter((x) => x.aid !== a.aid) : [...p, a]))} />
          <Img src={a.cover} w={106} h={60} className={s.thumb} /><span className={cx('clamp2', hang(a.title))}>{a.title}</span>{inside && <small>已在合集</small>}
        </label>
      })}
    </div>
  </Dialog>
}
