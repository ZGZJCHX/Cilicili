import type { ReactNode } from 'react'
import { Slider, Switch } from '@/ui'
import s from './settings.module.css'

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return <div className={s.group}>{title && <h3>{title}</h3>}{children}</div>
}
export function Row({ title, hint, children }: { title: ReactNode; hint?: ReactNode; children?: ReactNode }) {
  return <div className={s.row}><div className={s.label}><span>{title}</span>{hint && <small>{hint}</small>}</div>{children}</div>
}
export const Toggle = ({ title, hint, on, onChange }: { title: string; hint?: string; on: boolean; onChange(v: boolean): void }) =>
  <Row title={title} hint={hint}><Switch label={title} on={on} onChange={onChange} /></Row>
export function Range({ title, value, min, max, step, format, onChange }: { title: string; value: number; min: number; max: number; step: number; format(v: number): string; onChange(v: number): void }) {
  return <Row title={title}><div className={s.range}><Slider label={title} {...{ value, min, max, step, onChange }} /><output className="num">{format(value)}</output></div></Row>
}
