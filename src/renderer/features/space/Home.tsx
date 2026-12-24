import { useQuery } from '@tanstack/react-query'
import { Play } from 'lucide-react'
import { Button, Empty, ErrorState, Img, Skeleton, VideoGrid, openVideo, cx, hang } from '@/ui'
import { ago, count, duration } from '@/lib/format'
import { nav } from '@/lib/nav'
import { A, api, fromArchive, fromSearch, toColls, useCols, type Coll } from './data'
import { collAll, type CollRef } from './collections'
import s from './space.module.css'

export function Home({ mid, self, me, onTab }: { mid: number; self: boolean; me: number; onTab(t: string): void }) {
  // 没有置顶时接口返回 53016，按空处理
  const top = useQuery({ queryKey: ['space', 'top', mid], queryFn: () => api.get(A + '/x/space/top/arc', { vmid: mid }).catch((e) => (e.code === 53016 ? null : Promise.reject(e))) })
  const master = useQuery({ queryKey: ['space', 'master', mid], queryFn: () => api.get<any[]>(A + '/x/space/masterpiece', { vmid: mid }) })
  const notice = useQuery({ queryKey: ['space', 'notice', mid], queryFn: () => api.get<string>(A + '/x/space/notice', { mid }) }).data
  const recent = useQuery({ queryKey: ['space', 'recent', mid], queryFn: () => api.get(A + '/x/space/wbi/arc/search', { mid, pn: 1, ps: 30, order: 'pubdate', order_avoided: true, platform: 'web' }, { wbi: true }) })
  const colls = useQuery({ queryKey: ['space', 'home-colls', mid], queryFn: () => api.get(A + '/x/polymer/web-space/home/seasons_series', { mid, page_num: 1, page_size: 5 }) })
  const [ref, cols] = useCols(272)
  const videos = (recent.data?.list?.vlist ?? []).map((v: any) => fromSearch(v, mid))
  const featured = (master.data ?? []).filter((v) => v.bvid !== top.data?.bvid).map(fromArchive)
  const list = toColls(colls.data?.items_lists)
  const t = top.data
  const loading = recent.isPending || top.isPending || master.isPending
  const nothing = !loading && !t && !videos.length && !featured.length && !list.length

  if (loading) return <div ref={ref} className={s.sections}><VideoGrid items={[]} loading={cols * 2} /></div>

  return <div ref={ref} className={s.sections}>
    {(t || notice) && <div className={s.topRow} data-solo={!t || undefined}>
      {t && <article className={s.feature} data-plate="row" tabIndex={0} onClick={() => openVideo(fromArchive(t))} onKeyDown={(e) => { if (e.key === 'Enter') openVideo(fromArchive(t)) }}><div className={s.featureLift} data-lift>
        <div className={s.featureCover}><Img src={t.pic} w={460} h={259} eager className={s.featureImg} /><span className="num">{duration(t.duration)}</span></div>
        <div className={s.featureText}>
          <small>置顶</small>
          <h3 className={cx('clamp2', hang(t.title))} title={t.title}>{t.title}</h3>
          <p className="num">{count(t.stat?.view)}播放　{count(t.stat?.like)}点赞　{ago(t.pubdate)}</p>
          {t.reason ? <blockquote>{t.reason}</blockquote> : <p className={s.desc}>{t.desc}</p>}
        </div>
      </div></article>}
      {!!notice && <aside className={s.notice}><h4>公告</h4><p className="selectable">{notice}</p></aside>}
    </div>}
    {!!featured.length && <section><div className={s.sectionHead}><h2>代表作</h2></div><VideoGrid items={featured} /></section>}
    {recent.error ? <ErrorState error={recent.error} onRetry={() => void recent.refetch()} /> : !!videos.length && <section>
      <div className={s.sectionHead}><h2>最近投稿</h2><Button small kind="ghost" onClick={() => onTab('videos')}>全部 {count(recent.data?.page?.count)} 个</Button></div>
      <VideoGrid items={videos.slice(0, cols * 2)} />
    </section>}
    {colls.isPending && <Skeleton h={200} style={{ borderRadius: 'var(--r-in)' }} />}
    {list.map((c) => <CollRow key={c.kind + c.id} c={c} mid={mid} me={me} cols={cols} />)}
    {nothing && <Empty title={self ? '你还没有投稿' : '还没有投稿视频'}>{self ? <Button kind="primary" onClick={() => nav.go('creator', { tab: 'upload' })}>去投稿</Button> : <p>可以到“动态”里看看最近发了什么。</p>}</Empty>}
  </div>
}

function CollRow({ c, mid, me, cols }: { c: Coll; mid: number; me: number; cols: number }) {
  const ref: CollRef = { kind: c.kind, id: c.id }
  return <section>
    <div className={s.sectionHead}>
      <h2 className="clamp1" title={c.title}>{c.title}</h2><span className="num">{c.kind === 's' ? '合集' : '系列'}　{c.total} 个视频</span>
      <Button small kind="ghost" icon={<Play size={14} />} onClick={() => void collAll(mid, ref, me)}>播放全部</Button>
      <Button small kind="ghost" onClick={() => nav.go('space', { mid, tab: `lists:${c.kind}${c.id}` })}>查看全部</Button>
    </div>
    <VideoGrid items={c.videos.slice(0, cols)} />
  </section>
}
