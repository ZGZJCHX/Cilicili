import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { A, api } from '@/lib/api'
import { nav } from '@/lib/nav'
import { Empty, ErrorState, Img, Skeleton, Tabs, cx, hang } from '@/ui'
import type { TimelineDay } from './data'
import s from './bangumi.module.css'

const WEEK = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']

export function Timeline() {
  const [types, setTypes] = useState<1 | 4>(1)
  const [picked, setPicked] = useState('')
  const q = useQuery({ queryKey: ['pgc-timeline', types], staleTime: 5 * 60e3, queryFn: () => api.get<TimelineDay[]>(A + '/pgc/web/timeline', { types, before: 6, after: 6 }) })
  const days = q.data ?? []
  const day = days.find((d) => d.date === picked) ?? days.find((d) => d.is_today) ?? days[0]
  const eps = day?.episodes ?? []
  return <section className={s.section} id="pgc-timeline">
    <div className={s.head}>
      <h2>新番时间表</h2>
      <Tabs value={types} onChange={(v) => setTypes(v)} options={[{ value: 1, label: '番剧' }, { value: 4, label: '国创' }]} />
    </div>
    {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <>
      <div data-picks="" className={s.days} role="tablist">{q.isPending ? <Skeleton h={48} style={{ borderRadius: 'var(--r-in)' }} /> : days.map((d) => <button key={d.date} role="tab" aria-selected={d === day} data-today={!!d.is_today || undefined} onClick={() => setPicked(d.date)}>
        <b>{d.is_today ? '今天' : WEEK[d.day_of_week]}</b><small className="num">{d.date}</small>
      </button>)}</div>
      {q.isPending ? <div className={s.tl}>{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} h={72} style={{ borderRadius: 'var(--r-in)' }} />)}</div>
        : !eps.length ? <Empty small title="这一天没有更新" />
        : <div className={s.tl}>{eps.map((e) => <button key={e.episode_id || e.season_id} className={s.titem} data-plate="row" data-follow={!!e.follow || undefined} title={e.title}
            onClick={() => nav.go('season', e.published && e.episode_id ? { epId: e.episode_id } : { seasonId: e.season_id })}><span className={s.flift} data-lift>
          <span className={`${s.time} num`} data-later={!e.published || undefined}>{e.pub_time}</span>
          <Img src={e.square_cover || e.cover} w={60} h={60} className={s.tcover} />
          <span className={s.ttext}>
            <b className={cx('clamp1', hang(e.title))}>{e.title}</b>
            <span className="clamp1">{e.delay ? <em className={s.delay}>{[e.delay_index, e.delay_reason].filter(Boolean).join(' ') || '本周停更'}</em> : e.pub_index}{!!e.follow && <em><Check size={12} />已追</em>}</span>
          </span>
        </span></button>)}</div>}
    </>}
  </section>
}
