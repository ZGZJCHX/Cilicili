/** 纯函数：消息内容、通知正文的解析。不依赖界面，可单测。 */
export interface Msg {
  sender_uid: number; receiver_type: 1 | 2; receiver_id: number
  msg_type: number; content: string; msg_seqno: number | string; msg_key: string | number
  timestamp: number; msg_status: number; msg_source: number
}
export type Json = Record<string, any>
export const body = (m: Pick<Msg, 'content'>): Json => { try { const v = JSON.parse(m.content); return v && typeof v === 'object' ? (Array.isArray(v) ? { list: v } : v) : { content: String(v) } } catch { return { content: m.content } } }
/** 撤回指令、推广自动回复、GPT 消息不显示 */
export const hidden = (m: Pick<Msg, 'msg_type'>) => m.msg_type === 5 || m.msg_type === 16 || m.msg_type === 19
export const isHint = (m: Pick<Msg, 'msg_type' | 'msg_status'>) => m.msg_status === 1 || m.msg_type === 18 || m.msg_type > 100
/** 灰字提示：content 是 [{text, jump_url?}] 的 JSON 字符串 */
export function hintText(m: Pick<Msg, 'content'>): string {
  const c = body(m).content
  if (typeof c !== 'string') return ''
  try { const a = JSON.parse(c); return Array.isArray(a) ? a.map((x) => x?.text ?? '').join('') : c } catch { return c }
}
export const richText = (b: Json): string => (b.paragraph?.text?.nodes ?? []).map((n: any) => n.word?.words ?? n.link?.show_text?.words ?? n.raw_text ?? '').join('')
/** 会话列表里的一行摘要 */
export function summary(m: Msg | undefined | null, me: number): string {
  if (!m || m.msg_type === 16 || m.msg_type === 19) return ''
  if (m.msg_status === 1 || m.msg_type === 5) return `${m.sender_uid === me ? '你' : '对方'}撤回了一条消息`
  const b = body(m), t = b.title ?? ''
  switch (m.msg_type) {
    case 1: return String(b.content ?? '').replace(/\s+/g, ' ')
    case 2: return '[图片]'
    case 6: return '[表情]'
    case 7: case 14: return '[分享] ' + t
    case 10: return t
    case 11: return '[视频] ' + t
    case 12: return '[文章] ' + t
    case 13: return t || '[图片]'
    case 18: return hintText(m)
    case 53: return richText(b)
    default: return m.msg_type > 100 ? hintText(m) : '[暂不支持的消息]'
  }
}
const seq = (m: Msg) => BigInt(m.msg_seqno || 0)
/** 按 msg_key 去重、按序号升序合并；序号为 0 的是还没发出去的，排最后 */
export function mergeMsgs(old: Msg[], add: Msg[]): Msg[] {
  const map = new Map(old.map((m) => [String(m.msg_key), m]))
  for (const m of add) {
    // 撤回指令的 content 就是被撤回那条的 key
    if (m.msg_type === 5) { const k = m.content.replace(/\D/g, ''), t = map.get(k); if (t) map.set(k, { ...t, msg_status: 1 }) }
    map.set(String(m.msg_key), m)
  }
  return [...map.values()].sort((a, b) => { const x = seq(a), y = seq(b); return x === y ? a.timestamp - b.timestamp : !x ? 1 : !y ? -1 : x < y ? -1 : 1 })
}

export interface Token { text: string; url?: string; emote?: string }
const LINK = /(https?:\/\/[\w\-.~:/?#[\]@!$&'()*+,;=%]+|BV1[0-9A-Za-z]{9}(?![0-9A-Za-z]))/
/** 文字 → 表情、链接、BV 号、普通文字 */
export function tokenize(s: string, emotes: Record<string, string> = {}): Token[] {
  const out: Token[] = []
  const push = (t: Token) => { const l = out.at(-1); if (l && !l.url && !l.emote && !t.url && !t.emote) l.text += t.text; else if (t.text) out.push(t) }
  for (const part of s.split(LINK)) {
    if (LINK.test(part)) { const tail = /[.,;:!?)\]']+$/.exec(part)?.[0] ?? '', url = tail ? part.slice(0, -tail.length) : part; push({ text: url, url }); push({ text: tail }) }
    else for (const p of part.split(/(\[[^[\]\s]{1,20}\])/)) push(emotes[p] ? { text: p, emote: emotes[p] } : { text: p })
  }
  return out
}
/** 系统通知正文：外面可能包一层 {"web": "..."}，里面有 #{文字}{"链接"} */
export function noticeTokens(content: string): Token[] {
  let s = content
  try { const j = JSON.parse(content); if (j && typeof j === 'object') s = String(j.web ?? j.content ?? content) } catch {}
  const out: Token[] = []
  let at = 0
  for (const m of s.matchAll(/#\{([^}]*)\}\{"([^"]*)"\}/g)) { out.push(...tokenize(s.slice(at, m.index))); if (m[1]) out.push(m[2] ? { text: m[1], url: m[2] } : { text: m[1] }); at = m.index + m[0].length }
  out.push(...tokenize(s.slice(at)))
  return out
}

export interface CommentRef { root: number; rpid: number }
/** 通知里指向的那条评论。客户端链接里的楼层最全，优先用它；没有再看 root_id/source_id */
export function commentRef(i: { native_uri?: string; root_id?: number; source_id?: number; item_id?: number; type?: string }): CommentRef | undefined {
  const n = i.native_uri ?? ''
  const g = (re: RegExp) => Number(re.exec(n)?.[1]) || 0
  const root = g(/comment_root_id=(\d+)/) || g(/comment\/detail\/\d+\/\d+\/(\d+)/)
  if (root) return { root, rpid: g(/comment_secondary_id=(\d+)/) || g(/anchor=(\d+)/) || root }
  const rpid = i.source_id || (i.type === 'reply' ? i.item_id : 0) || 0
  return rpid ? { root: i.root_id || rpid, rpid } : undefined
}
/** "2026-12-23 18:05:00"（北京时间）→ 秒 */
export const beijing = (s: string) => Math.floor(Date.parse(s.replace(' ', 'T') + '+08:00') / 1000) || 0
