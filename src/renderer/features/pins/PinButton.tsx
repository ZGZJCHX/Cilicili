import { Pin as PinIcon, PinOff } from 'lucide-react'
import { togglePin } from '@/features/following/data'
import { usePins, type Pin } from '@/lib/pins'
import { Button } from '@/ui'

/** 把一个 UP 固定到侧栏 / 取消固定，带撤销 */
export function PinButton({ pin, small }: { pin: Pin; small?: boolean }) {
  const on = usePins((x) => x.pins.some((p) => p.mid === pin.mid)), ready = usePins((x) => x.ready)
  return <Button small={small} disabled={!ready} aria-pressed={on} icon={on ? <PinOff size={16} /> : <PinIcon size={16} />} onClick={(e) => { e.stopPropagation(); togglePin(pin) }}>{on ? '取消固定' : '固定到侧栏'}</Button>
}
