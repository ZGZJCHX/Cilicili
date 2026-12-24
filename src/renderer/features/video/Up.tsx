import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { BarChart3, FolderPen, Pin, Plus, UserMinus } from 'lucide-react'
import { A, ApiError, api } from '@/lib/api'
import { count } from '@/lib/format'
import { nav } from '@/lib/nav'
import { useMe } from '@/lib/me'
import { pinsApi, usePins } from '@/lib/pins'
import { Avatar, Button, openMenu, toast, toastError } from '@/ui'
import { GroupDialog } from './Dialogs'
import { needLogin } from './Actions'
import { patchRelation, type Detail, type Relation } from './data'
import s from './video.module.css'

export function Up({ d, rel }: { d: Detail; rel?: Relation }) {
  const v = d.View, { mid, name, face } = v.owner, me = useMe(), qc = useQueryClient()
  const [group, setGroup] = useState(false)
  const pinned = usePins((x) => x.pins.some((p) => p.mid === mid))
  const on = rel?.attention ?? d.Card.following
  const local = (y: boolean) => { patchRelation(v.bvid, { attention: y }); qc.setQueryData<Detail>(['video', v.bvid], (x) => x && { ...x, Card: { ...x.Card, following: y, follower: x.Card.follower + (y ? 1 : -1) } }) }
  const set = async (y: boolean) => {
    if (!(await needLogin())) return
    local(y)
    try {
      await api.post(A + '/x/relation/modify', { fid: mid, act: y ? 1 : 2, re_src: 11 }).catch((e) => { if (!(y && e instanceof ApiError && e.code === 22014)) throw e })
      void qc.invalidateQueries({ queryKey: ['video-rel'], refetchType: 'none' })
      if (!y) toast('已取消关注', { action: { label: '撤销', onClick: () => void set(true) } })
    } catch (e) { local(!y); toastError(e) }
  }
  const staff = v.staff?.filter((x) => x.mid !== mid) ?? []
  return <section className={s.up}>
    <div className={s.upRow}>
      <Avatar src={face} size={44} mid={mid} name={name} />
      <div className={s.upText}><button type="button" className="clamp1" onClick={() => nav.go('space', { mid })}>{name}</button><p className="clamp1" title={d.Card.card.sign}><span className="num">{count(d.Card.follower)}</span> 粉丝{d.Card.card.sign && <>　{d.Card.card.sign}</>}</p></div>
      {me?.mid === mid ? <Button icon={<BarChart3 size={16} />} onClick={() => nav.go('creator', { tab: 'data', bvid: v.bvid })}>查看数据</Button>
        : on ? <Button onClick={(e) => openMenu(e.currentTarget, [
          { label: '设置分组', icon: <FolderPen size={16} />, onClick: () => setGroup(true) },
          { label: pinned ? '从侧栏移除' : '固定到侧栏', icon: <Pin size={16} />, onClick: () => pinsApi.toggle({ mid, name, face }) },
          { label: '取消关注', icon: <UserMinus size={16} />, danger: true, onClick: () => void set(false) },
        ])}>已关注</Button> : <Button kind="primary" icon={<Plus size={16} />} onClick={() => void set(true)}>关注</Button>}
    </div>
    {!!staff.length && <ul className={s.staff} aria-label="合作者">{staff.map((x) => <li key={x.mid}><button type="button" title={`${x.name}，${count(x.follower)} 粉丝`} onClick={() => nav.go('space', { mid: x.mid })}><Avatar src={x.face} size={32} name={x.name} /><span><b className="clamp1">{x.name}</b><small className="clamp1">{x.title}</small></span></button></li>)}</ul>}
    {group && <GroupDialog mid={mid} name={name} onClose={() => setGroup(false)} />}
  </section>
}
