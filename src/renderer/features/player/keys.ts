/** 播放页快捷键。输入框聚焦、菜单或弹窗打开时不响应。 */
import { usePlayer } from '@/lib/player-bus'
import { getSettings, setSettings } from '@/lib/settings'
import { frame, go, seek, setBoost, setMuted, setVolume, stepRate, toggle, video } from './core'
import { host, setLayout, toggleLayout } from './place'
import { closePop, usePop } from './Pop'
import { hud } from './state'
import { duration } from '@/lib/format'

const editing = (e: Element | null) => !!e && (/^(TEXTAREA|SELECT)$/.test(e.tagName) || (e.tagName === 'INPUT' && (e as HTMLInputElement).type !== 'range') || (e as HTMLElement).isContentEditable)
export const jump = (d: number) => { const t = Math.max(0, Math.min(video.duration || 0, video.currentTime + d)); seek(t); hud(`${d > 0 ? '快进' : '后退'}到 ${duration(t)}`) }
export const toggleDanmaku = () => { const on = !getSettings().danmaku.on; void setSettings({ danmaku: { on } }); hud(on ? '弹幕已开' : '弹幕已关') }
let wake = () => {}
export const onKeyActivity = (f: () => void) => { wake = f }

export function bindKeys() {
  let held = false, armed = false
  const down = (e: KeyboardEvent) => {
    const { target, layout } = usePlayer.getState()
    if (!target || !host.checkVisibility() || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return
    const el = document.activeElement
    if (editing(el) || document.querySelector('[role=dialog],[role=menu]')) return
    // 用键盘选中了播放器外面的按钮：空格、方向键归它
    if (el && el !== document.body && !host.contains(el) && el.matches('button:focus-visible,a:focus-visible,[role=tab]:focus-visible') && /^( |Arrow)/.test(e.key)) return
    const run: Record<string, () => void> = {
      ' ': toggle, k: toggle, f: () => toggleLayout('full'), w: () => toggleLayout('wide'), t: () => toggleLayout('web'), d: toggleDanmaku, m: () => setMuted(!video.muted, true), n: () => void go('next'),
      '[': () => stepRate(-1), ']': () => stepRate(1),
      ArrowLeft: () => jump(-5), ArrowUp: () => setVolume(video.volume + 0.05, true), ArrowDown: () => setVolume(video.volume - 0.05, true),
      ',': () => { video.pause(); seek(video.currentTime - frame()) }, '.': () => { video.pause(); seek(video.currentTime + frame()) },
    }
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key, repeatable = /^(Arrow(Left|Up|Down)|[,.])$/.test(key)
    if (key === 'Escape') { if (usePop.getState().id) { e.preventDefault(); return closePop() } if (layout !== 'normal') { e.preventDefault(); if (layout === 'full') toggleLayout('full'); else setLayout('normal') } return }
    if (key === 'ArrowRight') { e.preventDefault(); armed = true; if (e.repeat && !held) { held = true; setBoost(true) } return }
    if (/^\d$/.test(key)) { e.preventDefault(); const t = ((video.duration || 0) * Number(key)) / 10; seek(t); hud(`跳到 ${duration(t)}`); wake(); return }
    if (!run[key]) return
    e.preventDefault(); if (e.repeat && !repeatable) return
    run[key](); wake()
  }
  const up = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowRight') return
    const tap = armed && !held; armed = false
    if (held) { held = false; setBoost(false) } else if (tap) { jump(5); wake() }
  }
  const blur = () => { armed = false; if (held) { held = false; setBoost(false) } }
  addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', blur)
  return () => { removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', blur) }
}
