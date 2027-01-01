/** 已经播了多久。since 是开播的秒级时间戳，没有就不显示 */
export function onAirFor(since: number | undefined, now = Date.now()): string {
  if (!since) return ''
  const m = Math.floor((now / 1000 - since) / 60)
  return m < 1 ? '刚开播' : m < 60 ? `已播 ${m} 分钟` : m < 1440 ? `已播 ${Math.floor(m / 60)} 小时` : `已播 ${Math.floor(m / 1440)} 天`
}
