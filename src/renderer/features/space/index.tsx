/** 用户空间，点进来就是投稿。tab: videos（home 同义） | dynamic | article | lists[:s<id>|:r<id>] | opus | fav[:<id>] | bangumi | followings | followers */
import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, Empty, ErrorState, HeaderTabs, Page } from '@/ui'
import { queryClient } from '@/lib/query'
import { nav } from '@/lib/nav'
import { useMe } from '@/lib/me'
import { A, ApiError, api } from './data'
import { Header } from './Header'
import { Videos } from './Videos'
import { Dynamics } from './Dynamics'
import { ListDetail, Lists } from './Lists'
import { Opus } from './Opus'
import { FavoriteFolder, Favorites } from './Favorites'
import { Bangumi } from './Bangumi'
import { People } from './People'
import s from './space.module.css'

export default function Space({ mid, tab: asked = 'videos' }: { mid: number; tab?: string }) {
  const tab = asked === 'home' ? 'videos' : asked
  const me = useMe()
  const self = !!me && me.mid === mid
  const q = useQuery({ queryKey: ['space', 'info', mid], queryFn: () => api.get(A + '/x/space/wbi/acc/info', { mid }, { wbi: true }) })
  const nums = useQuery({ queryKey: ['space', 'navnum', mid], queryFn: () => api.get(A + '/x/space/navnum', { mid }) }).data
  const stat = useQuery({ queryKey: ['space', 'stat', mid], queryFn: () => api.get(A + '/x/relation/stat', { vmid: mid }) }).data
  const [name, sub] = tab.split(':')
  const go = (t: string) => nav.replace('space', { mid, tab: t })
  // 标签在顶栏，切过去从头看起
  const page = useRef<HTMLDivElement>(null), last = useRef(tab)
  useEffect(() => {
    if (last.current === tab) return
    last.current = tab
    page.current?.scrollTo({ top: 0 })
  }, [tab])

  const gone = q.error instanceof ApiError && (q.error.code === -404 || q.error.code === -626)
  if (gone) return <Page><Empty title="这个账号不存在或已经注销"><p>UID {mid}</p><Button onClick={nav.back}>返回</Button></Empty></Page>
  if (q.error && !q.data) return <Page><ErrorState error={q.error} onRetry={() => void q.refetch()} /></Page>

  // 关注和粉丝从头图里的数字进，打开时才在顶栏占一格
  const tabs = [
    { value: 'videos', label: '投稿' }, { value: 'dynamic', label: '动态' }, { value: 'opus', label: '图文' }, { value: 'article', label: '专栏' },
    { value: 'lists', label: '合集' }, { value: 'fav', label: '收藏' }, { value: 'bangumi', label: '追番' },
    ...(name === 'followings' ? [{ value: 'followings', label: '关注' }] : name === 'followers' ? [{ value: 'followers', label: '粉丝' }] : []),
  ]
  const coll = name === 'lists' && sub ? { kind: sub[0] as 's' | 'r', id: Number(sub.slice(1)) } : null

  return <Page ref={page} pad={false} key={mid} onRefresh={() => void queryClient.invalidateQueries({ queryKey: ['space'] })}>
    <HeaderTabs value={name} options={tabs} onChange={go} />
    <div className={s.wrap}>
      <Header mid={mid} info={q.data} self={self} onTab={go} />
      {q.data?.silence === 1 && <p className={s.warn}>这个账号正在封禁中</p>}
      <div className={s.body}>
        {name === 'dynamic' ? <Dynamics mid={mid} self={self} />
          : coll ? <ListDetail key={sub} mid={mid} me={me?.mid ?? 0} {...coll} />
          : name === 'lists' ? <Lists mid={mid} me={me?.mid ?? 0} />
          : name === 'opus' ? <Opus key="opus" mid={mid} type="dynamic" />
          : name === 'article' ? <Opus key="article" mid={mid} type="article" />
          : name === 'fav' ? (sub ? <FavoriteFolder key={sub} mid={mid} self={self} id={Number(sub)} /> : <Favorites mid={mid} self={self} />)
          : name === 'bangumi' ? <Bangumi mid={mid} self={self} />
          : name === 'followings' || name === 'followers' ? <People key={name} mid={mid} self={self} me={me?.mid ?? 0} kind={name} />
          : <Videos mid={mid} self={self} />}
      </div>
    </div>
  </Page>
}
