import { useId } from 'react'

/** 静态电视脸：只用于整页的空、断网、失效和完成。不做动画。
 *  实心机身、五官挖空，和侧栏"我的"是同一张脸 */
export type Face = 'empty' | 'offline' | 'gone' | 'done'
const FACES: Record<Face, { line: string; width: number; fill?: string }> = {
  /* 平静：竖眼、浅笑 */
  empty: { line: 'M14 19.500v3.500M26 19.500v3.500M17 28q3 1.800 6 0', width: 3 },
  /* 断线：晕眼、波浪嘴 */
  offline: { line: 'M11.800 19l4.400 4.400M16.200 19l-4.400 4.400M23.800 19l4.400 4.400M28.200 19l-4.400 4.400M15 29q1.250-2 2.500 0t2.500 0t2.500 0t2.500 0', width: 2.2 },
  /* 失效：闭眼、平嘴 */
  gone: { line: 'M11.500 21q2.500 2.800 5 0M23.500 21q2.500 2.800 5 0M17.500 28.500h5', width: 2.4 },
  /* 完成：弯眼、张嘴笑 */
  done: { line: 'M11.500 22.500q2.500-4.400 5 0M23.500 22.500q2.500-4.400 5 0', width: 2.6, fill: 'M14.500 25.500h11c0 3.300-2.400 5.500-5.500 5.500s-5.500-2.200-5.500-5.500Z' },
}
export const TvFace = ({ face = 'empty', size = 40 }: { face?: Face; size?: number }) => {
  const id = 'tv' + useId().replace(/\W/g, ''), f = FACES[face]
  return <svg width={size} height={size} viewBox="0 0 40 40" fill="currentColor" aria-hidden data-face={face}>
    <mask id={id}><rect width="40" height="40" fill="#fff" /><path d={f.line} fill="none" stroke="#000" strokeWidth={f.width} strokeLinecap="round" strokeLinejoin="round" />{f.fill && <path d={f.fill} fill="#000" />}</mask>
    <path d="M12.500 5l4.500 5.500M27.500 5L23 10.500" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    <rect x="3.500" y="10" width="33" height="26" rx="8" mask={`url(#${id})`} />
  </svg>
}
