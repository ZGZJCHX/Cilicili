/** 详情页和专栏页右侧的作者卡 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { A, api } from '@/lib/api'
import { count } from '@/lib/format'
import { nav } from '@/lib/nav'
import { ChevronDown } from 'lucide-react'
import { Avatar, Button, Skeleton, openMenu } from '@/ui'
import { follow } from './store'
import s from './dynamic.module.css'

export function AuthorPanel({ mid, name, face, following, self }: { mid: number; name: string; face: string; following: boolean; self: boolean }) {
  const q = useQuery({ queryKey: ['up-card', mid], queryFn: () => api.get(A + '/x/web-interface/card', { mid, photo: false }) })
  const [on, set] = useState<boolean | null>(null)
  const isOn = on ?? q.data?.following ?? following
  return <section>
    <div className={s.authorTop}>
      <Avatar src={face} size={52} mid={mid} name={name} />
      <div className={s.who}>
        <button type="button" className="clamp1" onClick={() => nav.go('space', { mid })}>{name}</button>
        {q.data ? <small className="num">{count(q.data.follower)}粉丝 · {count(q.data.archive_count)}投稿</small> : <Skeleton w={110} h={12} />}
      </div>
      {!self && <Button small kind={isOn ? 'default' : 'primary'} onClick={(e) => isOn ? openMenu(e.currentTarget, [{ label: '取消关注', danger: true, onClick: () => void follow(mid, name, false, set) }]) : void follow(mid, name, true, set)}>{isOn ? <>已关注<ChevronDown size={14} /></> : '关注'}</Button>}
    </div>
    {q.data?.card?.sign && <p className="clamp2">{q.data.card.sign}</p>}
  </section>
}
