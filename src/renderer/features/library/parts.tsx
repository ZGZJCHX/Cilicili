/** 资料库各页共用：页头、多选、网格、按键式加载。 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Check } from 'lucide-react'
import { Button, cx, useGhost } from '@/ui'
import s from './library.module.css'

/** 吸顶的本页工具条；页签在顶栏（index.tsx） */
export function Head({ children }: { children: ReactNode }) {
  return <div className={s.head}><div className={s.tools}>{children}</div></div>
}

export interface Selection {
  active: boolean
  has(k: string): boolean
  /** 当前列表里选中的，按列表顺序 */
  picked: string[]
  total: number
  enter(): void
  exit(): void
  all(): void
  toggle(k: string, shift: boolean): void
}
export function useSelection(keys: string[]): Selection {
  const [sel, set] = useState<Set<string> | null>(null)
  const anchor = useRef<string | null>(null), ks = useRef(keys)
  ks.current = keys
  const active = !!sel
  const exit = () => { set(null); anchor.current = null }
  const all = () => set((cur) => new Set(ks.current.every((k) => cur?.has(k)) ? [] : ks.current))
  useEffect(() => {
    if (!active) return
    const f = (e: KeyboardEvent) => {
      if (document.querySelector('[role=dialog],[role=menu]') || (e.target as HTMLElement).closest?.('input,textarea')) return
      if (e.key === 'Escape') exit()
      else if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); all() }
    }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  }, [active])
  return {
    active, exit, all,
    has: (k) => !!sel?.has(k),
    picked: sel ? keys.filter((k) => sel.has(k)) : [],
    total: keys.length,
    enter: () => set(new Set()),
    toggle(k, shift) {
      const from = anchor.current ? keys.indexOf(anchor.current) : -1, to = keys.indexOf(k)
      set((cur) => {
        const n = new Set(cur)
        if (shift && from >= 0) keys.slice(Math.min(from, to), Math.max(from, to) + 1).forEach((x) => n.add(x))
        else if (n.has(k)) n.delete(k)
        else n.add(k)
        return n
      })
      anchor.current = k
    },
  }
}
/** 网格里的一格；多选时整张卡变成复选框 */
export function Cell({ sel, id, label, dim, children }: { sel: Selection; id: string; label: string; /** 看完的标题退一档 */ dim?: boolean; children: ReactNode }) {
  const on = sel.has(id)
  return <div className={cx(s.cell, dim && !on && s.seen, on && s.picked)}>
    {children}
    {sel.active && <button type="button" role="checkbox" aria-checked={on} aria-label={label} className={s.pick} onClick={(e) => sel.toggle(id, e.shiftKey)}><span>{on && <Check size={16} strokeWidth={3} />}</span></button>}
  </div>
}
export const Grid = ({ children, min = 248 }: { children: ReactNode; min?: number }) => <div className={s.grid} style={{ '--min': min + 'px' } as CSSProperties}>{children}</div>
/** 多选操作条，浮在页面底部 */
export const ActionBar = (p: { sel: Selection; children: ReactNode }) => (p.sel.active ? <Bar {...p} /> : null)
function Bar({ sel, children }: { sel: Selection; children: ReactNode }) {
  const n = sel.picked.length, ref = useRef<HTMLDivElement>(null)
  useGhost(ref)
  return <div ref={ref} className={cx('float', s.bar)} role="toolbar" aria-label="多选操作">
    <strong className="num">已选 {n} 项</strong>
    <Button small kind="ghost" onClick={sel.all} disabled={!sel.total}>{n && n === sel.total ? '取消全选' : '全选'}</Button>
    <i />
    <fieldset disabled={!n}>{children}</fieldset>
    <i />
    <Button small kind="ghost" onClick={sel.exit} title="Esc">完成</Button>
  </div>
}
export const SelectButton = ({ sel }: { sel: Selection }) => <Button onClick={sel.active ? sel.exit : sel.enter} disabled={!sel.active && !sel.total}>{sel.active ? '退出选择' : '选择'}</Button>
