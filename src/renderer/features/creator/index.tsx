/** 创作中心：七个标签都懒加载，看过的留在后台，切回来筛选和滚动位置还在 */
import { Activity, Suspense, lazy, useRef, type ReactNode } from 'react'
import { nav } from '@/lib/nav'
import type { CreatorTab, Routes } from '@/lib/types'
import { useMe } from '@/lib/me'
import { Button, Empty, HeaderTabs, Page, Skeleton } from '@/ui'
import s from './creator.module.css'

const Overview = lazy(() => import('./Overview'))
const Data = lazy(() => import('./Stats'))
const ContentTab = lazy(() => import('@/features/creator-manage/tabs').then((m) => ({ default: m.ContentTab })))
const FansTab = lazy(() => import('@/features/creator-manage/tabs').then((m) => ({ default: m.FansTab })))
const CommentsTab = lazy(() => import('@/features/creator-comments/tabs').then((m) => ({ default: m.CommentsTab })))
const DanmakuTab = lazy(() => import('@/features/creator-comments/tabs').then((m) => ({ default: m.DanmakuTab })))
const UploadTab = lazy(() => import('@/features/creator-upload/tabs').then((m) => ({ default: m.UploadTab })))

const TABS: { value: CreatorTab; label: string }[] = [
  { value: 'overview', label: '概览' }, { value: 'content', label: '稿件' }, { value: 'data', label: '数据' }, { value: 'comments', label: '评论' },
  { value: 'danmaku', label: '弹幕' }, { value: 'fans', label: '粉丝' }, { value: 'upload', label: '投稿' },
]
const VIEW: Record<CreatorTab, (bvid?: string) => ReactNode> = {
  overview: () => <Overview />, content: () => <ContentTab />, data: (b) => <Data bvid={b} />, comments: (b) => <CommentsTab bvid={b} />,
  danmaku: (b) => <DanmakuTab bvid={b} />, fans: () => <FansTab />, upload: (b) => <UploadTab bvid={b} />,
}
const Wait = () => <Page><div className={s.wait}><Skeleton h={120} style={{ borderRadius: 'var(--r-in)' }} /><Skeleton h={320} style={{ borderRadius: 'var(--r-in)' }} /></div></Page>

export default function Creator({ tab = 'overview', bvid }: Routes['creator']) {
  const me = useMe()
  // 每个标签记住自己上次的稿件，切走再切回来不丢
  const seen = useRef(new Map<CreatorTab, string | undefined>())
  seen.current.set(tab, bvid)
  // 没登录时每一块都会各自报“要登录”，整个创作中心只说一次
  if (me && !me.isLogin) return <div className={s.gate}><Empty title="创作中心需要登录"><p>登录后能看播放和涨粉，回复评论和弹幕，管理稿件和粉丝，也能投稿。</p><Button kind="primary" onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></Empty></div>
  return <>
    <HeaderTabs value={tab} options={TABS} onChange={(t) => nav.replace('creator', { tab: t, bvid: t === 'upload' ? undefined : seen.current.get(t) })} />
    {[...seen.current].map(([t, b]) => <Activity key={t} mode={t === tab ? 'visible' : 'hidden'}><div className={s.tab}><Suspense fallback={<Wait />}>{VIEW[t](b)}</Suspense></div></Activity>)}
  </>
}
