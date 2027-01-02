import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BadgeCheck, Ban, Clapperboard, Ellipsis, ExternalLink, Link2, Mail, Radio } from 'lucide-react'
import { Avatar, Button, Fold, IconButton, Skeleton, cx, openMenu, toast, type MenuItem } from '@/ui'
import { PinButton } from '@/features/pins/PinButton'
import { count, img } from '@/lib/format'
import { nav } from '@/lib/nav'
import { A, api, https } from './data'
import { FollowButton, block, unblock, useRel } from './Follow'
import s from './space.module.css'

export function Header({ mid, info, self, onTab }: { mid: number; info: any; self: boolean; onTab(t: string): void }) {
  const stat = useQuery({ queryKey: ['space', 'stat', mid], queryFn: () => api.get(A + '/x/relation/stat', { vmid: mid }) }).data
  const up = useQuery({ queryKey: ['space', 'upstat', mid], queryFn: () => api.get(A + '/x/space/upstat', { mid }) }).data
  const rel = useQuery({ queryKey: ['space', 'relation', mid], enabled: !self, queryFn: () => api.get(A + '/x/space/wbi/acc/relation', { mid }, { wbi: true }) }).data
  const override = useRel((x) => x.attr[mid])
  const attr: number = override ?? rel?.relation?.attribute ?? (info?.is_followed ? 2 : 0)
  const followsMe = [1, 2, 6].includes(rel?.be_relation?.attribute)
  const [open, setOpen] = useState(false), [over, setOver] = useState(false)
  const name: string = info?.name ?? ''
  const photo = https(info?.top_photo_v2?.l_img || (info?.top_photo ? (info.top_photo.includes('//') ? info.top_photo : 'https://i0.hdslb.com/' + info.top_photo) : ''))
  const url = `https://space.bilibili.com/${mid}`
  const more = (): MenuItem[] => [
    { label: '复制主页链接', icon: <Link2 size={16} />, onClick: () => window.bili.clipboard.writeText(url).then(() => toast('已复制链接')) },
    { label: '复制 UID', icon: <Link2 size={16} />, onClick: () => window.bili.clipboard.writeText(String(mid)).then(() => toast('已复制 ' + mid)) },
    { label: '在浏览器打开', icon: <ExternalLink size={16} />, onClick: () => window.bili.openExternal(url) },
    ...(self ? [] : [{ sep: true, label: '' }, attr === 128 ? { label: '解除拉黑', icon: <Ban size={16} />, onClick: () => void unblock(mid) } : { label: '拉黑', icon: <Ban size={16} />, danger: true, onClick: () => void block(mid, name, attr) }]),
  ]
  const stats: [string, number | undefined, string?][] = [['关注', stat?.following, 'followings'], ['粉丝', stat?.follower, 'followers'], ['获赞', up?.likes], ['播放', up?.archive?.view]]
  const live = info?.live_room?.liveStatus === 1 ? info.live_room : null

  return <header className={s.header}>
    <div className={s.banner} data-photo={photo ? '' : undefined} style={photo ? { backgroundImage: `url("${img(photo, 1700)}")` } : undefined}>
    <div className={s.identity}>
      {info ? <span className={s.face}><Avatar src={info.face} size={88} name={name} /></span> : <Skeleton w={88} h={88} style={{ borderRadius: '50%' }} />}
      <div className={s.who}>
        {info ? <>
          <div className={s.nameRow}>
            <h1 className={cx('clamp1', 'selectable')} title={name}>{name}</h1>
            <span className={s.level} title={info.is_senior_member ? '硬核会员' : '用户等级'}>LV{info.level}{info.is_senior_member ? ' 硬核' : ''}</span>
            {info.sex === '男' && <span className={s.sex}>男</span>}{info.sex === '女' && <span className={s.sex}>女</span>}
            {live && <button type="button" className={s.live} onClick={() => nav.go('room', { id: live.roomid })}><Radio size={13} />直播中</button>}
          </div>
          {!!info.official?.title && <p className={cx(s.official, 'clamp1')} title={info.official.title + (info.official.desc ? ' · ' + info.official.desc : '')} data-org={info.official.type === 1 || undefined}><BadgeCheck size={15} />{info.official.title}</p>}
          <div title={open ? undefined : info.sign} onClick={() => (over || open) && setOpen(!open)}><Fold open={open} lines={1} onOver={setOver} className={cx(s.sign, 'selectable')}>{info.sign || '这个人还没有写签名'}</Fold></div>
        </> : <><Skeleton w={220} h={26} /><Skeleton w={300} style={{ marginTop: 12 }} /><Skeleton w={420} style={{ marginTop: 12 }} /></>}
      </div>
    </div>
    </div>
    <div className={s.meta}>
      <div className={s.stats}>
        {stats.map(([label, v, tab]) => tab ? <button key={label} type="button" onClick={() => onTab(tab)}><b className="num">{v === undefined ? '-' : count(v)}</b>{label}</button> : <span key={label} title={v?.toLocaleString()}><b className="num">{v === undefined ? '-' : count(v)}</b>{label}</span>)}
      </div>
      <div className={s.actions}>
        {self ? <>
          <Button kind="primary" icon={<Clapperboard size={16} />} onClick={() => nav.go('creator')}>创作中心</Button>
          <Button onClick={() => nav.go('creator', { tab: 'content' })}>稿件管理</Button>
        </> : info && <>
          <FollowButton mid={mid} attr={attr} special={rel?.relation?.special === 1} followsMe={followsMe} />
          <Button icon={<Mail size={16} />} onClick={() => nav.go('messages', { tab: 'chat', talker: mid })}>发私信</Button>
          <PinButton pin={{ mid, name, face: info.face }} />
        </>}
        <IconButton label="更多" onClick={(e) => openMenu(e.currentTarget, more())}><Ellipsis size={18} /></IconButton>
      </div>
    </div>
  </header>
}
