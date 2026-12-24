/** 从 0 开始的整洁刻度。whole：只出整数刻度（次数、人数） */
export function ticks(max: number, n = 4, whole = true): number[] {
  if (!(max > 0)) return [0, 1]
  const raw = max / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p
  let step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p
  if (whole) step = Math.max(1, Number.isInteger(step) ? step : Math.ceil(step))
  const out = [0]
  while (out[out.length - 1] < max - 1e-9) out.push(+(out.length * step).toPrecision(12))
  return out
}
/** 横轴挑哪些位置写字：均匀，首尾尽量都在，不重叠 */
export function pickLabels(n: number, room: number): number[] {
  if (n <= 1) return n ? [0] : []
  const k = Math.max(2, Math.min(n, room)), step = Math.max(1, Math.ceil((n - 1) / (k - 1)))
  const out: number[] = []
  for (let i = n - 1; i >= 0; i -= step) out.unshift(i)
  return out
}
