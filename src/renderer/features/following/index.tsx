import { Activity } from 'react'
import type { Routes } from '@/lib/types'
import { All } from './All'
import { usePrefs } from './data'
import { Up } from './Up'

/** 全部关注常驻，点开某个 UP 再回来时位置和列表都还在 */
export default function Following({ mid, tab }: Routes['following']) {
  const ready = usePrefs((x) => x.ready)
  if (!ready) return null
  return <><Activity mode={mid ? 'hidden' : 'visible'}><All tab={mid ? undefined : tab} /></Activity>{!!mid && <Up key={mid} mid={mid} tab={tab} />}</>
}
