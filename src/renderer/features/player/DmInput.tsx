import { useRef, useState } from 'react'
import { SendHorizontal } from 'lucide-react'
import { cx, Segmented } from '@/ui'
import { Pop } from './Pop'
import { sendDanmaku } from './dmlayer'
import s from './player.module.css'
const COLORS: [number, string][] = [[0xffffff, '白'], [0xfe0302, '红'], [0xff7204, '橙'], [0xffaa02, '橘黄'], [0xffff00, '黄'], [0xa0ee00, '草绿'], [0x00cd00, '绿'], [0x019899, '青'], [0x4266be, '蓝'], [0x89d5ff, '浅蓝'], [0xcc0273, '紫红'], [0x9b9b9b, '灰']]
/** 样式在两处输入框之间共用 */
const style = { color: 0xffffff, mode: 1 }
export function DmInput({ id }: { id: string }) {
  const [text, set] = useState(''), [busy, setBusy] = useState(false), [color, setColor] = useState(style.color), [mode, setMode] = useState(style.mode), ref = useRef<HTMLInputElement>(null)
  const send = async () => { if (!text.trim() || busy) return; setBusy(true); const ok = await sendDanmaku(text, color, mode); setBusy(false); if (ok) { set(''); ref.current?.blur() } }
  return <form className={s.dmform} onSubmit={(e) => { e.preventDefault(); void send() }}>
    <Pop id={'style-' + id} label="弹幕颜色和位置" className={s.dmstyle} trigger={<span style={{ borderColor: '#' + color.toString(16).padStart(6, '0') }}>A</span>}>
      <div className={s.form} style={{ width: 236 }}><Segmented value={mode} onChange={(m) => setMode((style.mode = m))} options={[{ value: 1, label: '滚动' }, { value: 5, label: '顶部' }, { value: 4, label: '底部' }]} />
        <div className={s.colors}>{COLORS.map(([c, n]) => <button key={c} type="button" aria-label={n} aria-pressed={c === color} style={{ background: '#' + c.toString(16).padStart(6, '0') }} onClick={() => setColor((style.color = c))} />)}</div></div>
    </Pop>
    <input ref={ref} value={text} maxLength={100} placeholder="发条弹幕" aria-label="弹幕内容" onChange={(e) => set(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault(); if (e.key === 'Escape') ref.current?.blur() }} />
    <button type="submit" className={cx(s.send)} disabled={!text.trim() || busy} aria-label="发送弹幕"><SendHorizontal size={16} /></button>
  </form>
}
