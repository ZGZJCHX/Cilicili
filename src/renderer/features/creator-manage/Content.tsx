import { useState } from 'react'
import { Page, Tabs, useSlot } from '@/ui'
import { Videos } from './Videos'
import { Texts } from './Texts'
import { Seasons } from './Seasons'
import { Drafts } from './Drafts'
import { Keep } from './parts'
import { queryClient } from './data'
import s from './manage.module.css'

type Kind = 'video' | 'text' | 'season' | 'draft'
const VIEW = { video: Videos, text: Texts, season: Seasons, draft: Drafts }

export function ContentTab() {
  const [kind, setKind] = useState<Kind>('video')
  // 换内容用文字标签（和数据、评论、粉丝页一样），各自的筛选跟在同一行用分段控件
  const [at, tabs] = useSlot(<Tabs<Kind> value={kind} onChange={setKind} options={[{ value: 'video', label: '视频' }, { value: 'text', label: '图文' }, { value: 'season', label: '合集' }, { value: 'draft', label: '草稿' }]} />)
  return <Page onRefresh={() => void queryClient.invalidateQueries({ queryKey: ['cm'] })}><div className={s.root}>
    <Keep value={kind} render={(k) => { const V = VIEW[k]; return <V tabs={at} /> }} />{tabs}
  </div></Page>
}
