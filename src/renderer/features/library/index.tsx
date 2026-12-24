/** 资料库：历史、稍后再看、收藏、追番追剧。看过的页签保留在后台，切回来时筛选和滚动位置还在。 */
import { Activity, useRef } from 'react'
import type { Routes, LibraryTab } from '@/lib/types'
import { History } from './History'
import { Later } from './Later'
import { Fav } from './Fav'
import { Bangumi } from './Bangumi'
import { HeaderTabs } from '@/ui'
import { nav } from '@/lib/nav'
import s from './library.module.css'

const TABS: { value: LibraryTab; label: string }[] = [{ value: 'history', label: '历史' }, { value: 'later', label: '稍后再看' }, { value: 'fav', label: '收藏' }, { value: 'bangumi', label: '追番追剧' }]

export default function Library({ tab = 'history', folder }: Routes['library']) {
  const visited = useRef(new Set<LibraryTab>())
  visited.current.add(tab)
  const views = { history: <History />, later: <Later />, fav: <Fav folder={folder} />, bangumi: <Bangumi /> }
  return <><HeaderTabs value={tab} options={TABS} onChange={(t) => nav.replace('library', { tab: t })} />{[...visited.current].map((t) => <Activity key={t} mode={t === tab ? 'visible' : 'hidden'}><div className={s.tab}>{views[t]}</div></Activity>)}</>
}
