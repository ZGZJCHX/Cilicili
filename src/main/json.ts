/** 解析 JSON，把超过 2^53 的整数转成字符串（动态 id、弹幕 id、私信 msg_key 等否则会丢精度） */
export function parseBig(t: string): unknown {
  const safe = /\d{16}/.test(t) ? t.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (m) => (m[0] !== '"' && m.length > 15 && /^-?\d+$/.test(m) && !Number.isSafeInteger(Number(m)) ? `"${m}"` : m)) : t
  try { return JSON.parse(safe) } catch { return null }
}
