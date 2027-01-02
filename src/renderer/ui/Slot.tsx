import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** 这一页显示出来时，把共用的那一份接到这里 */
function Slot({ of }: { of: HTMLElement }) {
  const at = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { const to = at.current!; if (of.parentElement === to) return; if (of.isConnected && to.moveBefore) to.moveBefore(of, null); else to.append(of) })
  return <div ref={at} style={{ minWidth: 0 }} />
}
/** 几个留在后台的页共用一份标签：切换时整个搬到新的那页里。每页各画一份的话，第一次打开的那页没有旧位置可滑（docs/展开收起.md 第 4 节）。
 *  返回 [放在每页里的占位, 放在这几页外面的本体] */
export function useSlot(node: ReactNode) {
  const [bar] = useState(() => Object.assign(document.createElement('div'), { style: 'display: flex' }))
  return [<Slot of={bar} />, createPortal(node, bar)] as const
}
