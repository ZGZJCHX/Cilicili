import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { UserX } from 'lucide-react'
import type { FeedCard, VideoTags } from '../../../main/features/_feed-core'
import { Button, Dialog, ErrorState, Skeleton } from '@/ui'
import { block, clean } from './store'
import s from './home.module.css'

/** 不感兴趣：选要屏蔽的标签或 UP */
export function Dislike({ v, onClose }: { v: FeedCard; onClose(): void }) {
  const q = useQuery({ queryKey: ['home', 'tags', v.bvid], queryFn: () => window.bili.invoke<VideoTags>('feed:tags', v.bvid).catch((e) => { throw clean(e) }) })
  const [picked, pick] = useState<string[]>([])
  const [up, setUp] = useState(false)
  const owner = q.data?.owner ?? v.author
  const n = picked.length + (up ? 1 : 0)
  const done = () => {
    onClose()
    const names = [...(up ? [owner!.name] : []), ...picked]
    void block({ tags: picked, ups: up ? [{ mid: owner!.mid, name: owner!.name }] : [], videos: [v.bvid] }, n ? `已屏蔽 ${names.slice(0, 2).join('、')}${n > 2 ? ` 等 ${n} 项` : ''}` : '已隐藏这条视频')
  }
  return <Dialog open onClose={onClose} title="不感兴趣" width={520} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" onClick={done}>{n ? `屏蔽 ${n} 项` : '只隐藏这条'}</Button></>}>
    <p className={s.vtitle}>{v.title}</p>
    <h4 className={s.label}>屏蔽标签</h4>
    {q.isPending ? <div className={s.chips}>{[64, 88, 56, 104, 72, 60, 92].map((w, i) => <Skeleton key={i} w={w} h={32} style={{ borderRadius: 'var(--r-full)' }} />)}</div>
      : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      : q.data.tags.length ? <div className={s.chips}>{q.data.tags.map((t) => { const on = picked.includes(t.name); return <button key={t.name} type="button" data-press="" data-tint={on || undefined} aria-pressed={on} className={s.chip} onClick={() => pick(on ? picked.filter((x) => x !== t.name) : [...picked, t.name])}>{t.name}{t.kind === 'zone' && <small>分区</small>}</button> })}</div>
      : <p className={s.hint}>这条视频没有标签</p>}
    {!!owner?.mid && <><h4 className={s.label}>屏蔽 UP 主</h4><div className={s.chips}><button type="button" data-press="" data-tint={up || undefined} aria-pressed={up} className={s.chip} onClick={() => setUp(!up)}><UserX size={14} />{owner.name}</button></div></>}
  </Dialog>
}
