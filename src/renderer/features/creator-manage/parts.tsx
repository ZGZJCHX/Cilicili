import { Activity, useRef, type ReactNode } from 'react'
import { Segmented } from '@/ui'
import s from './manage.module.css'

/** 次级筛选：分段控件，数量跟在后面 */
export function Filter<T extends string>({ value, options, onChange }: { value: T; options: readonly (readonly [T, string, (number | string)?])[]; onChange(v: T): void }) {
  return <Segmented<T> value={value} onChange={onChange} options={options.map(([k, text, n]) => ({ value: k, label: n === undefined ? text : <>{text}<span className={s.n}>{n}</span></> }))} />
}

/** 看过的视图留在后台：切回来筛选、搜索和已加载的内容都还在 */
export function Keep<T extends string>({ value, render }: { value: T; render(v: T): ReactNode }) {
  const seen = useRef(new Set<T>())
  seen.current.add(value)
  return <>{[...seen.current].map((v) => <Activity key={v} mode={v === value ? 'visible' : 'hidden'}>{render(v)}</Activity>)}</>
}
