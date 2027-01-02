import { Suspense, lazy, useLayoutEffect, useRef, type ComponentType } from 'react'
import { nav } from '@/lib/nav'
import { Page, Skeleton } from '@/ui'
import { General, Playback, Shortcuts } from './basic'
import { Account } from './Account'
import { Danmaku } from './Danmaku'
import s from './settings.module.css'

/** 首页推荐过滤由首页功能提供，没有它时不显示这个分区 */
const filterMod = Object.values(import.meta.glob<{ default: ComponentType }>('../home/FilterSettings.tsx'))[0]
const Filter = filterMod ? lazy(filterMod) : null

const SECTIONS: { id: string; label: string; body: ComponentType }[] = [
  { id: 'general', label: '通用', body: General },
  { id: 'playback', label: '播放', body: Playback },
  { id: 'danmaku', label: '弹幕', body: Danmaku },
  ...(Filter ? [{ id: 'feed', label: '首页推荐', body: () => <Suspense fallback={<Skeleton h={240} style={{ borderRadius: 'var(--r-in)' }} />}><Filter /></Suspense> }] : []),
  { id: 'keys', label: '快捷键', body: Shortcuts },
  { id: 'account', label: '账号', body: Account },
]

export default function SettingsPage({ section }: { section?: string }) {
  const cur = SECTIONS.find((x) => x.id === section) ?? SECTIONS[0]
  const Body = cur.body
  const page = useRef<HTMLDivElement>(null), shown = useRef(cur.id)
  // 换分区从头看；离开设置页再回来保持原来的位置
  useLayoutEffect(() => { if (shown.current !== cur.id) { shown.current = cur.id; page.current?.scrollTo({ top: 0 }) } }, [cur.id])
  // 不放大标题：分区列表本身对齐 logo 那条竖轴
  return <Page ref={page}>
    <div className={s.layout}>
      <nav data-picks="" className={s.nav} aria-label="设置分区">
        {SECTIONS.map((x) => <button key={x.id} type="button" aria-current={x.id === cur.id ? 'page' : undefined} onClick={() => nav.replace('settings', { section: x.id })}>{x.label}</button>)}
      </nav>
      <section className={s.content} aria-label={cur.label}><Body key={cur.id} /></section>
    </div>
  </Page>
}
