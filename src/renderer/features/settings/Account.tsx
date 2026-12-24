import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { A, api } from '@/lib/api'
import { count } from '@/lib/format'
import { useMe } from '@/lib/me'
import { nav } from '@/lib/nav'
import { Avatar, Button, Empty, Skeleton, confirm, toast, toastError } from '@/ui'
import s from './settings.module.css'

export function Account() {
  const me = useMe()
  const [busy, setBusy] = useState(false)
  const q = useQuery({ queryKey: ['me', 'stat'], enabled: !!me?.isLogin, queryFn: () => api.get<{ following: number; follower: number; dynamic_count: number }>(A + '/x/web-interface/nav/stat') })
  const stat = q.data
  if (!me) return <div className={s.who}><Skeleton w={72} h={72} style={{ borderRadius: '50%' }} /><Skeleton w={160} h={20} /></div>
  if (!me.isLogin) return <Empty title="还没有登录"><p>登录后才能看到动态、收藏、历史和创作数据。</p><Button kind="primary" onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></Empty>
  const logout = async () => {
    if (!(await confirm({ title: '退出登录？', body: '下次使用需要重新扫码。', ok: '退出登录', danger: true }))) return
    setBusy(true)
    try { await window.bili.auth.logout(); toast('已退出登录') } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  const nums: [string, number | undefined][] = [['关注', stat?.following], ['粉丝', stat?.follower], ['动态', stat?.dynamic_count], ['硬币', me.money]]
  return <>
    <div className={s.who}>
      <Avatar src={me.face} size={72} />
      <div className={s.whoText}><strong className="clamp1" title={me.uname}>{me.uname}</strong><small className="num">LV{me.level_info?.current_level} · UID {me.mid}</small></div>
      <Button small onClick={() => nav.go('space', { mid: me.mid })}>我的主页</Button>
    </div>
    <dl className={s.stats}>{nums.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="num">{v !== undefined ? count(v) : q.isError ? '—' : <Skeleton w={48} h={22} />}</dd></div>)}</dl>
    <Button kind="danger" busy={busy} onClick={logout}>退出登录</Button>
  </>
}
