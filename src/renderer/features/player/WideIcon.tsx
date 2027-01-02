/** 宽屏：带进度线的屏幕，尖角朝外是放宽，朝里是收回。形状照 YouTube 2025 版播放器重画（用户 2027-01-02） */
import s from './player.module.css'
export const WideIcon = ({ on, size = 20 }: { on: boolean; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
  <rect x="2" y="4" width="20" height="16" rx="2.5" /><path className={s.wide} data-on={on || undefined} />
</svg>
