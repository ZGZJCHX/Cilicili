import type { Row } from './data'
/** 选集搜索：按标题里的字找，纯数字同时认第几集。只留集本身，不留分节标题和嵌套的分P */
export function filterRows(rows: Row[], q: string, season: boolean): Row[] {
  const k = q.trim().toLowerCase()
  if (!k) return rows
  const kind = season ? 'ep' : 'page'
  const hit = rows.filter((r) => r.kind === kind && ((r as { no: number }).no === Number(k) || (r as { label: string }).label.toLowerCase().includes(k)))
  // 序号正好对上的排最前
  return /^\d+$/.test(k) ? [...hit.filter((r) => r.kind !== 'section' && r.no === Number(k)), ...hit.filter((r) => r.kind !== 'section' && r.no !== Number(k))] : hit
}

/** 合集里每集标题常有一大段相同的开头，窄栏里截断后全长一个样。大多数集共有的开头换成省略号，露出不同的部分 */
export function shorten(labels: string[]): string[] {
  if (labels.length < 4) return labels
  const ref = [...labels].sort()[labels.length >> 1], need = labels.length * .7
  let n = 0
  while (n < ref.length && labels.filter((l) => l.startsWith(ref.slice(0, n + 1))).length >= need) n++
  // 别把编号切成两半：“第12”“第13”要从 12、13 开始
  while (n && /\d/.test(ref[n - 1])) n--
  if (n < 8) return labels
  const head = ref.slice(0, n)
  return labels.map((l) => (l.startsWith(head) && l.length > n ? '…' + l.slice(n).trimStart() : l))
}
