import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Tip, cx } from '@/ui'
import { useViewer } from '@/features/viewer'
import s from './shell.module.css'

const I = ({ d }: { d: string }) => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
const MIN = 'M3.25 8h9.5'
const MAX = 'M5.5 3.25h5a2.25 2.25 0 0 1 2.25 2.25v5a2.25 2.25 0 0 1-2.25 2.25h-5a2.25 2.25 0 0 1-2.25-2.25v-5A2.25 2.25 0 0 1 5.5 3.25Z'
const RESTORE = 'M4.75 5.5h4a1.75 1.75 0 0 1 1.75 1.75v4A1.75 1.75 0 0 1 8.75 13h-4A1.75 1.75 0 0 1 3 11.25v-4A1.75 1.75 0 0 1 4.75 5.5ZM6 3h4.75A2.25 2.25 0 0 1 13 5.25V10'
const X = 'M3.75 3.75l8.5 8.5M12.25 3.75l-8.5 8.5'

/** 自绘的窗口按钮，两个窗口共用。按钮本身一直铺到窗口的顶边和右边，鼠标甩到角落也点得中；看得见的只有圆 */
export function WindowButtons({ small }: { small?: boolean }) {
  const [w, set] = useState({ max: false, full: false, focus: true })
  useEffect(() => {
    const put = (p: Partial<typeof w>) => set((x) => ({ ...x, ...p }))
    const offs = [window.bili.on('win:max', (max: boolean) => put({ max })), window.bili.on('win:fullscreen', (full: boolean) => put({ full })), window.bili.on('win:focus', (focus: boolean) => put({ focus }))]
    void window.bili.invoke<typeof w>('window:state').then(put)
    return () => offs.forEach((f) => f())
  }, [])
  const viewing = useViewer((x) => x.urls.length > 0)
  if (w.full) return null
  // 不进 Tab 顺序、点完不留焦点，否则播放窗里按空格会再点一次
  const b = (label: string, d: string, onClick: () => void, close?: boolean) => <Tip text={label}><button type="button" tabIndex={-1} aria-label={label} data-close={close || undefined} onMouseDown={(e) => e.preventDefault()} onClick={onClick}><i className={cx('clear', s.wdisc)} /><span><I d={d} /></span></button></Tip>
  // 挂在 body 后面：拖动区按文档顺序叠加，排最后才不会被看图等后来盖上的拖动条吃掉点击
  return createPortal(<div className={s.wins} role="group" aria-label="窗口" data-small={small || undefined} data-blur={!w.focus || undefined}>
    {b('最小化', MIN, window.bili.win.minimize)}
    {b(w.max ? '还原' : '最大化', w.max ? RESTORE : MAX, window.bili.win.toggleMaximize)}
    {/* 看图时习惯点右上角关图：先关图，再点才关窗口 */}
    {b(viewing ? '关闭图片' : '关闭', X, () => (viewing ? useViewer.setState({ urls: [], index: 0 }) : window.bili.win.close()), true)}
  </div>, document.documentElement)
}
