import { createHash } from 'node:crypto'
const TAB = [46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52]
const base = (u: string) => u.split('/').pop()!.split('.')[0]
export const mixinKey = (imgUrl: string, subUrl: string) => {
  const raw = base(imgUrl) + base(subUrl)
  return TAB.map((i) => raw[i]).join('').slice(0, 32)
}
/** 返回带 wts、w_rid 的查询串 */
export function signWbi(params: Record<string, string>, key: string, now = Math.floor(Date.now() / 1000)) {
  const p: Record<string, string> = { ...params, wts: String(now) }
  const q = Object.keys(p).sort().map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(p[k].replace(/[!'()*]/g, ''))}`).join('&')
  return `${q}&w_rid=${createHash('md5').update(q + key).digest('hex')}`
}
