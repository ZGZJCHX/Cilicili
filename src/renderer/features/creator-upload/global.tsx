/** 顶栏里的上传进度：离开投稿页也看得到，点一下回去 */
import { TriangleAlert } from 'lucide-react'
import { IS_PLAYER, nav, useRoute } from '@/lib/nav'
import { ACTIVE, eta, left, useUploads, useDrafts, NEW } from './store'
import { cx } from '@/ui'
import s from './upload.module.css'

export default function UploadBadge() {
  const tasks = useUploads((x) => x.tasks), route = useRoute()
  if (IS_PLAYER || (route.name === 'creator' && route.params.tab === 'upload')) return null
  const live = tasks.filter((t) => ACTIVE.includes(t.state)), bad = tasks.filter((t) => t.state === 'error')
  if (!live.length && !bad.length) return null
  const sum = live.reduce((a, t) => ({ size: a.size + t.size, sent: a.sent + t.sent, speed: a.speed + t.speed }), { size: 0, sent: 0, speed: 0 })
  const p = live.length ? sum.sent / (sum.size || 1) : 0, rest = eta(sum), text = live.length ? `${Math.floor(p * 100)}%` : '上传失败'
  const go = () => {
    // 任务属于哪份草稿就回到哪份
    const id = (live[0] ?? bad[0]).id, key = Object.entries(useDrafts.getState()).find(([, d]) => d.form.parts.some((x) => x.taskId === id))?.[0]
    nav.go('creator', { tab: 'upload', bvid: key && key !== NEW ? key : undefined })
  }
  return <button type="button" className={cx('clear', s.pill)} data-bad={!live.length || undefined} aria-label={`投稿上传 ${text}`} title={live.length ? `正在上传 ${live.length} 个视频${rest !== null ? '，' + left(rest) : ''}` : bad[0].error} onClick={go}>
    {live.length ? <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden><circle cx="11" cy="11" r="9" /><circle cx="11" cy="11" r="9" pathLength="100" strokeDasharray={`${p * 100} 100`} /></svg> : <TriangleAlert size={20} />}
    <span className="num">{text}</span>
  </button>
}
