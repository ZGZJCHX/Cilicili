import { Check } from 'lucide-react'
import { isShown, setShown, useShown, withShown } from '@/lib/hidden'
import { Button, Dialog, Grow } from '@/ui'
import { FollowList } from './FollowList'
import { useFollows } from './follows'
import s from './pins.module.css'

/** 选择关注页显示哪些 UP：打勾的才显示。筛选后，“全选”“全不选”只作用于列出来的这些 */
export function ShownDialog({ open, onClose }: { open: boolean; onClose(): void }) {
  return open ? <Picker onClose={onClose} /> : null
}
function Picker({ onClose }: { onClose(): void }) {
  const shown = useShown(), all = useFollows().data ?? []
  const on = new Set(all.filter((x) => isShown(shown, x.mid)).map((x) => x.mid))
  return <Dialog open onClose={onClose} title="显示哪些 UP" width={560} footer={<><span className={s.sum}>{!shown.only ? '新关注的 UP 会自动显示' : '新关注的 UP 要勾选后才显示'}</span><Grow /><Button kind="primary" onClick={onClose}>完成</Button></>}>
    <div className={s.single}><FollowList selected={on} onToggle={(p) => setShown(withShown(shown, [p], !on.has(p.mid)))}
      on={<i className={s.check} data-on=""><Check size={14} strokeWidth={3} /></i>} off={<i className={s.check} />}
      bar={(rows, filtered) => { const n = rows.filter((x) => on.has(x.mid)).length, set = (show: boolean) => setShown(filtered ? withShown(shown, rows, show) : { only: !show, ups: [] })
        return <div className={s.bar}><span className="num">{filtered ? `列出 ${rows.length} 位，已选 ${n}` : `已选 ${n} / ${rows.length}`}</span><Grow /><Button small disabled={n === rows.length && (filtered || !shown.only)} onClick={() => set(true)}>全选</Button><Button small disabled={!n} onClick={() => set(false)}>全不选</Button></div> }} /></div>
  </Dialog>
}
