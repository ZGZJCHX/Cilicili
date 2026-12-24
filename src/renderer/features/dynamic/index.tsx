import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { A, api } from '@/lib/api'
import { count } from '@/lib/format'
import { nav } from '@/lib/nav'
import { useMe } from '@/lib/me'
import type { Routes } from '@/lib/types'
import { Empty, ErrorState, Page, Skeleton, Img } from '@/ui'
import { Comments } from '@/features/comments/Comments'
import { DynamicCard, OPUS_FEATURES } from './DynamicCard'
import { AuthorPanel } from './AuthorPanel'
import { authorOf, excerpt, isGone, thumbOf, visibleItems } from './model'
import { when } from './Major'
import s from './dynamic.module.css'

function Others({ mid, current }: { mid: number; current: string }) {
  const q = useQuery({ queryKey: ['dyn-space', mid], queryFn: () => api.get(A + '/x/polymer/web-dynamic/v1/feed/space', { host_mid: mid, offset: '', timezone_offset: -480, features: OPUS_FEATURES }, { wbi: true, referer: 'https://t.bilibili.com/' }) })
  const items = visibleItems(q.data?.items ?? []).filter((i) => i.id_str !== current && !i.modules?.module_tag).slice(0, 8)
  if (q.isError) return <ErrorState small error={q.error} onRetry={() => void q.refetch()} />
  if (!q.isLoading && !items.length) return null
  return <section className={s.others}>
    <h2>TA 的其他动态</h2>
    {q.isLoading && [0, 1, 2, 3].map((i) => <Skeleton key={i} h={56} style={{ borderRadius: 'var(--r-in)', marginTop: 12 }} />)}
    {items.map((i) => <button type="button" key={i.id_str} className={s.other} onClick={() => nav.go('dynamic', { id: i.id_str })}>
      <div><p className="clamp2">{excerpt(i)}</p><small className="num">{when(authorOf(i).pub_ts)}{i.modules?.module_stat?.like?.count ? ` · ${count(i.modules.module_stat.like.count)}赞` : ''}</small></div>
      {thumbOf(i) && <Img src={thumbOf(i)} w={72} h={54} className={s.otherThumb} />}
    </button>)}
  </section>
}

/** 动态 / 图文详情 */
export default function DynamicPage({ id, reply }: Routes['dynamic']) {
  const me = useMe()
  const q = useQuery({ queryKey: ['dyn', id], queryFn: () => api.get<{ item: any }>(A + '/x/polymer/web-dynamic/v1/detail', { id, timezone_offset: -480, features: OPUS_FEATURES }, { referer: 'https://t.bilibili.com/' }) })
  const item = q.data?.item
  const a = authorOf(item)
  const up = a.type === 'AUTHOR_TYPE_PGC' ? 0 : Number(a.mid) || 0
  const commentsRef = useRef<HTMLDivElement>(null)
  const scrolled = useRef(false)
  useEffect(() => {
    if (!reply || !item || scrolled.current) return
    const t = setTimeout(() => { scrolled.current = true; commentsRef.current?.scrollIntoView({ block: 'start' }) }, 500)
    return () => clearTimeout(t)
  }, [item, reply])

  return <Page onRefresh={() => void q.refetch()}>
    {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      : q.isLoading ? <div className={s.detail}><div><div className={s.head}><Skeleton w={44} h={44} style={{ borderRadius: '50%' }} /><div className={s.who}><Skeleton w={140} /><Skeleton w={90} style={{ marginTop: 8 }} /></div></div><Skeleton h={16} style={{ marginTop: 24 }} /><Skeleton h={16} w="80%" style={{ marginTop: 12 }} /><Skeleton h={320} style={{ borderRadius: 'var(--r-in)', marginTop: 16 }} /></div></div>
        : isGone(item) ? <Empty face="gone" title="这条动态不见了">可能已被删除，或者仅部分人可见</Empty>
          : <div className={s.detailWrap}><div className={s.detail} data-detail="">
            <main>
              <DynamicCard raw={item} full onRemoved={() => nav.back()} />
            </main>
            {item.basic?.comment_id_str && <div ref={commentsRef} data-comments="" className={s.detailComments}><Comments oid={item.basic.comment_id_str} type={item.basic.comment_type} upMid={up || undefined} focus={reply} /></div>}
            {up > 0 && <aside>
              <AuthorPanel mid={up} name={a.name} face={a.face} following={!!a.following} self={me?.mid === up} />
              <Others mid={up} current={id} />
            </aside>}
          </div></div>}
  </Page>
}
