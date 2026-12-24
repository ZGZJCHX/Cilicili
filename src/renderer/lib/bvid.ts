const X = 23442827791579n, MASK = 2251799813685247n, MAX = 1n << 51n, T = 'FcwAPNKTMug3GV5Lj7EJnHpWsx4tb8haYeviqBz6rkCy12mUSDQX9RdoZf'
export function av2bv(aid: number | string): string {
  const b = [...'BV1000000000']; let i = 11, t = (MAX | BigInt(aid)) ^ X
  while (t > 0n) { b[i--] = T[Number(t % 58n)]; t /= 58n }
  ;[b[3], b[9]] = [b[9], b[3]];[b[4], b[7]] = [b[7], b[4]]
  return b.join('')
}
export function bv2av(bv: string): number {
  const b = [...bv];[b[3], b[9]] = [b[9], b[3]];[b[4], b[7]] = [b[7], b[4]]
  return Number((b.slice(3).reduce((p, c) => p * 58n + BigInt(T.indexOf(c)), 0n) & MASK) ^ X)
}
