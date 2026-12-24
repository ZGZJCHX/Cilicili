/** 发布接口的请求体，纯函数。 */
export interface Content { raw_text: string; type: number; biz_id: string }
export interface PicInfo { img_src: string; img_width: number; img_height: number; img_size: number }

/** 把文本切成接口要的节点：@ 过的人是 type 2，表情是 type 9，其余是文字 */
export function toContents(text: string, atMap: Record<string, string>, emotes: Set<string>): Content[] {
  const out: Content[] = []
  const names = Object.keys(atMap).sort((a, b) => b.length - a.length)
  let buf = '', i = 0
  const flush = () => { if (buf) out.push({ raw_text: buf, type: 1, biz_id: '' }); buf = '' }
  while (i < text.length) {
    if (text[i] === '@') {
      const n = names.find((x) => text.startsWith(x, i + 1))
      if (n) { flush(); out.push({ raw_text: '@' + n, type: 2, biz_id: atMap[n] }); i += n.length + 1; continue }
    }
    if (text[i] === '[') {
      const end = text.indexOf(']', i), token = end > 0 ? text.slice(i, end + 1) : ''
      if (token && emotes.has(token)) { flush(); out.push({ raw_text: token, type: 9, biz_id: '' }); i = end + 1; continue }
    }
    buf += text[i++]
  }
  flush()
  return out
}

export interface Draft {
  text: string
  atMap: Record<string, string>
  emotes: Set<string>
  pics: PicInfo[]
  topic?: { id: number; name: string } | null
  repostId?: string
  /** 秒级时间戳 */
  timer?: number
  privateOnly?: boolean
  mid: number
  now?: number
}
export function buildBody(d: Draft) {
  const contents = toContents(d.text.trim(), d.atMap, d.emotes)
  if (!contents.length) contents.push({ raw_text: d.repostId ? '转发动态' : '', type: 1, biz_id: '' })
  const option: Record<string, number> = {}
  if (d.timer) option.timer_pub_time = d.timer
  if (d.privateOnly) option.private_pub = 1
  const now = Math.floor((d.now ?? Date.now()) / 1000)
  return {
    dyn_req: {
      content: { contents },
      scene: d.repostId ? 4 : d.pics.length ? 2 : 1,
      ...(d.pics.length ? { pics: d.pics } : {}),
      ...(d.topic ? { topic: { id: d.topic.id, name: d.topic.name, from_source: 'dyn.web.search', from_topic_id: 0 } } : {}),
      ...(Object.keys(option).length ? { option } : {}),
      meta: { app_meta: { from: 'create.dynamic.web', mobi_app: 'web' } },
      upload_id: `${d.mid}_${now}_${1000 + (now % 9000)}`,
    },
    ...(d.repostId ? { web_repost_src: { dyn_id_str: d.repostId } } : {}),
  }
}
export function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
