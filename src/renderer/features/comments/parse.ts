/** 评论正文分词（纯函数）。规则见 docs/api/comment.md 第 1 节。 */
import type { Content, JumpUrl } from './types'

export type Token =
  | { t: 'text'; v: string }
  | { t: 'emote'; v: string; url: string; big: boolean }
  | { t: 'at'; v: string; mid: number }
  | { t: 'link'; v: string; url: string }
  | { t: 'time'; v: string; sec: number; p?: number }

export function isAd(key: string, j: JumpUrl): boolean {
  const x = j.extra ?? {}
  if (x.goods_prefetched_cache || (x.goods_item_id && String(x.goods_item_id) !== '0')) return true
  return /b23\.tv\/(cm|mall)-|cm\.bilibili\.com|mall\.bilibili|gaoneng\.bilibili|sourceType=adPut|\btaobao\.com|\btmall\.com|\bjd\.com/i.test(key + ' ' + (j.pc_url ?? ''))
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const ID = /(?<![A-Za-z0-9])(BV1[0-9A-Za-z]{9}|av\d{1,18}|cv\d{1,12}|ep\d{3,10}|ss\d{3,10})(?![A-Za-z0-9])|(?<![\d:：])(?:(\d{1,3})#)?((?:\d{1,2}[:：]){1,2}\d\d)(?![\d:：])/
export function idUrl(id: string): string {
  const head = id.slice(0, 2).toLowerCase()
  if (head === 'cv') return 'https://www.bilibili.com/read/' + id.toLowerCase()
  if (head === 'ep' || head === 'ss') return 'https://www.bilibili.com/bangumi/play/' + id.toLowerCase()
  return head === 'bv' ? 'BV' + id.slice(2) : id
}
const https = (u: string) => (u.startsWith('//') ? 'https:' + u : u.replace(/^http:/, 'https:'))

export function tokenize(c: Content): Token[] {
  const out: Token[] = []
  const text = (v: string) => { if (!v) return; const l = out[out.length - 1]; if (l?.t === 'text') l.v += v; else out.push({ t: 'text', v }) }
  const jumps = c.jump_url ?? {}
  const names = new Map<string, number>()
  for (const m of c.members ?? []) names.set(m.uname, Number(m.mid))
  for (const [n, mid] of Object.entries(c.at_name_to_mid_str ?? {})) names.set(n, Number(mid))
  const keys = [
    ...Object.keys(jumps).filter(Boolean),
    ...[...names.keys()].map((n) => '@' + n),
    ...Object.keys(c.emote ?? {}),
    ...(c.vote ? [`{vote:${c.vote.id}}`] : []),
  ].sort((a, b) => b.length - a.length)
  // 最后一段：在纯文本里认 BV / av / cv / 时间戳
  const plain = (s: string) => {
    let m: RegExpExecArray | null
    while ((m = ID.exec(s))) {
      text(s.slice(0, m.index))
      if (m[1]) out.push({ t: 'link', v: m[1], url: idUrl(m[1]) })
      else out.push({ t: 'time', v: m[0], sec: m[3].split(/[:：]/).reduce((a, x) => a * 60 + Number(x), 0), p: m[2] ? Number(m[2]) : undefined })
      s = s.slice(m.index + m[0].length)
    }
    text(s)
  }
  const msg = c.message ?? ''
  if (!keys.length) { plain(msg); return out }
  const used = new Set<string>()
  let buf = ''
  msg.split(new RegExp(`(${keys.map(esc).join('|')})`)).forEach((part, i) => {
    if (!(i % 2)) { buf += part; return }
    const j = jumps[part]
    if (j) {
      if (isAd(part, j)) return
      if (j.extra?.is_word_search || (j.match_once && used.has(part))) { buf += part; return }
      used.add(part)
      const url = j.pc_url ? https(j.pc_url) : idUrl(part)
      plain(buf); buf = ''
      // 网页会用标题代替裸链接
      out.push({ t: 'link', v: j.title && /^(https?:|BV1|av\d|cv\d)/i.test(part) ? j.title : part, url })
    } else if (c.emote?.[part]) {
      plain(buf); buf = ''
      const e = c.emote[part]
      out.push({ t: 'emote', v: part, url: https(e.url), big: e.meta?.size === 2 })
    } else if (c.vote && part === `{vote:${c.vote.id}}`) {
      plain(buf); buf = ''
      out.push({ t: 'link', v: '投票：' + c.vote.title, url: https(c.vote.url) })
    } else {
      plain(buf); buf = ''
      out.push({ t: 'at', v: part, mid: names.get(part.slice(1))! })
    }
  })
  plain(buf)
  return out
}

/** 按内容估算行数，决定要不要折叠（不读布局，几千条也不卡） */
export const isLong = (message: string, lines = 8, /** 一行大约几个字 */ cols = 46) => message.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / cols)), 0) > lines
