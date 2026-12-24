/** 我的私信、通知、作品下的评论。全部只读：不发送、不删除、不上报私信已读 */
import { body, commentRef, hidden, hintText, mergeMsgs, noticeTokens, beijing, richText, type Msg } from '@/features/messages/content'
import { A, MSG, VC, info, oneLine, since, sleep, steady, when, zone, type Ctx, type Out } from './base'

const base = { build: 0, mobi_app: 'web' }, REF = { referer: MSG }
interface Session { talker_id: number; session_type: 1 | 2; session_ts: number; top_ts: number; unread_count: number; is_dnd: 0 | 1; is_follow: 0 | 1; system_msg_type: number; group_name: string; account_info?: { name: string }; last_msg?: Msg | null }

let mine: { mid: number; name: string; at: number } | null = null
async function me(c: Ctx) {
  if (mine && Date.now() - mine.at < 30e3) return mine // 只省掉连续调用，换账号后很快就会重新认
  const d = await c.api(A + '/x/web-interface/nav')
  if (!d.isLogin) throw Object.assign(new Error('没有登录'), { code: -101 })
  return (mine = { mid: d.mid, name: d.uname, at: Date.now() })
}
async function names(c: Ctx, ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>(), all = [...new Set(ids)].filter((x) => x > 0)
  for (let i = 0; i < all.length; i += 40) { const d = await steady(c, () => c.api<Record<string, { name: string }>>(A + '/x/polymer/pc-electron/v1/user/cards', { uids: all.slice(i, i + 40).join(','), ...base })).catch(() => ({})); for (const [k, v] of Object.entries(d ?? {})) out.set(Number(k), (v as any).name) }
  return out
}
/** 一条私信的正文，图片、分享都写成文字加网址 */
export function say(m: Msg): string {
  if (m.msg_status === 1) return '[已撤回]'
  const b = body(m)
  switch (m.msg_type) {
    case 1: return oneLine(b.content)
    case 2: return `[图片 ${b.url ?? ''}]`
    case 6: return `[表情 ${b.url ?? ''}]`
    case 7: case 14: return `[分享 ${oneLine(b.title)} ${b.bvid ? 'https://www.bilibili.com/video/' + b.bvid : b.url ?? ''}]`.replace(/ \]$/, ']')
    case 10: return `[通知] ${oneLine(b.title)} ${oneLine(b.text)}`.trim()
    case 11: return `[视频 ${oneLine(b.title)} ${b.bvid ? 'https://www.bilibili.com/video/' + b.bvid : ''}]`
    case 12: return `[文章 ${oneLine(b.title)}${b.rid ? ' cv' + b.rid : ''}]`
    case 13: return `[图片消息 ${oneLine(b.title)} ${b.jump_url ?? b.pic_url ?? ''}]`
    case 53: return oneLine(richText(b))
    default: return m.msg_type === 18 || m.msg_type > 100 ? oneLine(hintText(m)) : `[不认识的消息类型 ${m.msg_type}]`
  }
}
const isFeed = (s: Session) => s.system_msg_type > 0 || (s.session_type === 1 && [10, 11, 13].includes(s.last_msg?.msg_type ?? 0) && !s.unread_count)

async function* sessions(c: Ctx): AsyncGenerator<Session[]> {
  let end: number | undefined
  for (let k = 0; k < 100; k++) {
    const d = await steady(c, () => c.api(VC + '/session_svr/v1/session_svr/get_sessions', { session_type: 1, group_fold: 0, unfollow_fold: 0, sort_rule: 2, size: 20, end_ts: end, ...base }, { wbi: true, ...REF }))
    const l: Session[] = d?.session_list ?? []
    if (l.length) yield l
    const ts = l.filter((s) => !s.top_ts).map((s) => s.session_ts), next = ts.length ? Math.min(...ts) : l.at(-1)?.session_ts
    if (d?.has_more !== 1 || !l.length || !next || next === end) return
    end = next
    await sleep(50, c.signal)
  }
}
async function messages(c: Ctx, s: { talker_id: number; session_type: number }, limit: number, from = 0): Promise<{ list: Msg[]; more: boolean }> {
  let list: Msg[] = [], end: unknown, more = true
  while (more && list.filter((m) => !hidden(m)).length < limit) {
    const d = await steady(c, () => c.api(VC + '/svr_sync/v1/svr_sync/fetch_session_msgs', { talker_id: s.talker_id, session_type: s.session_type, size: 30, sender_device_id: 1, end_seqno: end as any, ...base }, { wbi: true, ...REF }))
    const l: Msg[] = d?.messages ?? []
    list = mergeMsgs(list, l); more = d?.has_more === 1 && !!l.length && String(d.min_seqno) !== String(end); end = d?.min_seqno
    if (from && l.some((m) => m.timestamp < from)) break
    if (more) { c.progress(`私信 ${list.length} 条`); await sleep(50, c.signal) }
  }
  const ok = list.filter((m) => !hidden(m) && m.timestamp >= from)
  return { list: ok.slice(-limit), more: more || ok.length > limit }
}
const talk = (list: Msg[], my: { mid: number; name: string }, who: (uid: number) => string) => list.map((m) => ({ from: m.sender_uid === my.mid ? my.name + '（我）' : who(m.sender_uid), uid: m.sender_uid, time: m.timestamp, text: say(m) }))
const talkText = (l: ReturnType<typeof talk>, pad = '') => l.map((m) => `${pad}[${when(m.time)}] ${m.from}：${m.text}`).join('\n')

export async function chats(c: Ctx, a: { limit?: number; unread_only?: boolean; since?: string; messages?: number; include_official?: boolean }): Promise<Out> {
  const my = await me(c), from = since(a.since), limit = a.limit ?? 20, got: Session[] = [], seen = new Set<string>()
  // 只看未读时，数够了就不用再往下翻
  let left = a.unread_only ? (await unread(c)).chat : Infinity
  outer: for await (const page of sessions(c)) {
    for (const s of page) {
      const k = s.session_type + ':' + s.talker_id
      if (!s.talker_id || seen.has(k)) continue
      seen.add(k); left -= s.unread_count || 0
      if (from && s.session_ts / 1e6 < from) { if (s.top_ts) continue; break outer }
      if ((!a.include_official && isFeed(s)) || (a.unread_only && !s.unread_count)) continue
      got.push(s)
      if (got.length >= limit) break outer
    }
    c.progress(`已看 ${seen.size} 个会话`)
    if (left <= 0) break
  }
  got.sort((x, y) => y.session_ts - x.session_ts)
  const nm = await names(c, got.filter((s) => s.session_type === 1).map((s) => s.talker_id)), title = (s: Session) => s.session_type === 2 ? s.group_name || '群聊' : nm.get(s.talker_id) ?? s.account_info?.name ?? '用户 ' + s.talker_id
  const data: any[] = []
  for (const s of got) {
    const n = a.messages ?? 0, m = n ? (await messages(c, s, Math.max(n, 1))).list : s.last_msg && !hidden(s.last_msg) ? [s.last_msg] : []
    const g = s.session_type === 2 ? await names(c, m.map((x) => x.sender_uid)) : null
    data.push({ name: title(s), uid: s.talker_id, group: s.session_type === 2, time: Math.floor(s.session_ts / 1e6), unread: s.unread_count, following: !!s.is_follow, muted: !!s.is_dnd, messages: talk(m, my, (u) => g?.get(u) ?? (u === s.talker_id ? title(s) : '用户 ' + u)) })
  }
  return { text: [`${data.length} 个会话${a.unread_only ? '（只看未读）' : ''}，新的在前。看这些不会把私信标成已读。${zone()}`, ...data.map((d) => `\n## ${d.name}（${d.group ? '群 ' : 'uid '}${d.uid}）${d.unread ? ` · ${d.unread} 条未读` : ''}${d.following ? ' · 已关注' : ''} · 最近 ${when(d.time)}\n${talkText(d.messages)}`)].join('\n'), data }
}
export async function chat(c: Ctx, a: { who: string; limit?: number; since?: string }): Promise<Out> {
  const my = await me(c), q = a.who.trim().replace(/^@/, ''), limit = a.limit === 0 ? 100000 : a.limit ?? 50
  let hit: Session | undefined, name = '', near: string[] = []
  if (/^\d+$/.test(q)) { // uid 直接查；群号在会话列表里找
    for await (const page of sessions(c)) { hit = page.find((s) => String(s.talker_id) === q); if (hit) break }
    hit ??= { talker_id: Number(q), session_type: 1 } as Session
  } else for await (const page of sessions(c)) {
    const nm = await names(c, page.filter((s) => s.session_type === 1).map((s) => s.talker_id)), of = (s: Session) => (s.session_type === 2 ? s.group_name : nm.get(s.talker_id) ?? s.account_info?.name) ?? ''
    hit = page.find((s) => of(s) === q)
    if (hit) break
    near.push(...page.map((s) => ({ s, n: of(s) })).filter((x) => x.n.toLowerCase().includes(q.toLowerCase())).map((x) => `${x.n}（${x.s.talker_id}）`))
  }
  if (!hit) throw new Error(near.length ? `没有叫 "${q}" 的会话，相近的有：${near.slice(0, 10).join('、')}` : `私信里没有和 "${q}" 的会话`)
  const { list, more } = await messages(c, hit, limit, since(a.since)), nm = await names(c, [hit.talker_id, ...list.map((m) => m.sender_uid)])
  name = hit.session_type === 2 ? hit.group_name || '群聊' : nm.get(hit.talker_id) ?? hit.account_info?.name ?? '用户 ' + hit.talker_id
  const l = talk(list, my, (u) => nm.get(u) ?? '用户 ' + u)
  return { text: `和 ${name}（${hit.talker_id}）的私信，${l.length} 条，旧的在前${more ? '；更早的还有，把 limit 调大可取' : ''}。${zone()}\n${talkText(l)}`, data: { name, uid: hit.talker_id, messages: l, more } }
}

// ---------- 通知 ----------
type Kind = 'reply' | 'at' | 'like' | 'system'
const KIND: Record<Kind, string> = { reply: '回复我的', at: '@我的', like: '收到的赞', system: '系统通知' }
const unread = async (c: Ctx) => {
  const [f, s] = await Promise.all([c.api(VC + '/x/im/web/msgfeed/unread', base, REF), c.api(VC + '/session_svr/v1/session_svr/single_unread', { unread_type: 0, show_unfollow_list: 1, show_dustbin: 1, ...base }, REF)])
  return { reply: f.reply ?? 0, at: f.at ?? 0, like: f.like ?? 0, system: f.sys_msg ?? 0, chat: (s.follow_unread ?? 0) + (s.unfollow_unread ?? 0) }
}
export async function overview(c: Ctx): Promise<Out> {
  const my = await me(c), n = await unread(c)
  return { text: `账号 ${my.name}（uid ${my.mid}）\n未读：私信 ${n.chat}（含 UP 主和官方推送） · 回复我的 ${n.reply} · @我的 ${n.at} · 收到的赞 ${n.like} · 系统通知 ${n.system}\n查这个不会清掉未读。`, data: { account: { mid: my.mid, name: my.name }, unread: n } }
}
export interface Notice { id: string; user?: string; uid?: number; time: number; isNew?: boolean; what: string; text: string; mine?: string; title?: string; url?: string; rpid?: string; merged?: number; pictures?: string[] }
export const notice = (kind: 'reply' | 'at', x: any, seen: number): Notice => {
  const i = x.item, time = x.reply_time ?? x.at_time, ref = commentRef(i)
  return { id: String(x.id), user: x.user?.nickname, uid: x.user?.mid, time, isNew: time > seen, what: kind === 'at' ? '@了我' : i.type === 'reply' ? '回复了我的评论' : `评论了我的${i.business || '作品'}`, text: i.source_content ?? '', mine: i.target_reply_content || i.root_reply_content || undefined, title: i.title || i.desc || undefined, url: i.uri, rpid: ref ? String(ref.rpid) : undefined, merged: x.counts > 1 ? x.counts : undefined }
}
/** 服务器会把同一作品下的几条新评论合成一条，只给最新那条；从评论区把其余的找回来 */
async function split(c: Ctx, x: any, n: Notice, my: number): Promise<Notice[]> {
  const i = x.item, pick: any[] = []
  let found = false
  const take = (l: any[]) => { for (const r of l) { if (pick.length >= x.counts) return; if (!found) { if (String(r.rpid) !== String(i.source_id)) continue; found = true } if (r.ctime <= n.time + 5 && r.mid !== my) pick.push(r) } }
  try {
    if (i.type === 'reply') {
      const root = commentRef(i)?.root ?? i.source_id, get = (pn: number) => c.api(A + '/x/v2/reply/reply', { oid: i.subject_id, type: i.business_id, root, pn, ps: 20 }), first = await get(1), last = Math.max(1, Math.ceil((first?.page?.count ?? 0) / 20))
      for (let pn = last; pn >= Math.max(1, last - 4) && pick.length < x.counts; pn--) take([...((pn === 1 ? first : await get(pn))?.replies ?? [])].reverse().filter((r: any) => !i.target_id || String(r.parent) === String(i.target_id)))
    } else for (let k = 0, next = 0; k < 6 && pick.length < x.counts; k++) {
      const d = await c.api(A + '/x/v2/reply/main', { oid: i.subject_id, type: i.business_id, mode: 2, next, ps: 30 })
      take(d?.replies ?? [])
      if (!d?.cursor || d.cursor.is_end) break
      next = d.cursor.next
    }
  } catch { return [n] }
  if (pick.length < 2) return [n]
  return pick.map((r, k) => ({ ...n, id: `${n.id}-${r.rpid}`, user: r.member?.uname, uid: r.mid, time: r.ctime, text: r.content?.message ?? '', rpid: String(r.rpid), pictures: r.content?.pictures?.map((p: any) => p.img_src), merged: k === pick.length - 1 && x.counts > pick.length ? x.counts - pick.length + 1 : undefined }))
}
export async function notices(c: Ctx, a: { kind: Kind; limit?: number; since?: string }): Promise<Out> {
  const my = await me(c), n = (await unread(c).catch(() => null))?.[a.kind] ?? 0, limit = a.limit ?? 30, from = since(a.since), out: Notice[] = []
  let p: any = null, seen = 0
  for (let page = 0; page < 200 && out.length < limit; page++) {
    let l: Notice[] = [], next: any = null
    if (a.kind === 'system') {
      const S = MSG + 'x/sys-msg/', raw: any[] = p ? await steady(c, () => c.api(S + 'query_notify_list', { cursor: p, data_type: 1, ...base }, REF)) ?? [] : (await Promise.all([c.api(S + 'query_unified_notify', { page_size: 10, ...base }, REF), c.api(S + 'query_user_notify', { page_size: 20, ...base }, REF)])).flatMap((x) => x?.system_notify_list ?? [])
      raw.sort((x, y) => (BigInt(y.cursor_str ?? y.cursor) > BigInt(x.cursor_str ?? x.cursor) ? 1 : -1))
      l = raw.map((x) => ({ id: String(x.cursor_str ?? x.cursor), time: beijing(x.time_at), what: '系统通知', title: x.title, text: noticeTokens(x.content).map((t) => (t.url && t.url !== t.text ? `${t.text}(${t.url})` : t.text)).join('') }))
      next = raw.at(-1)?.cursor_str ?? null
      if (next === p) next = null
    } else if (a.kind === 'like') {
      const d = await steady(c, () => c.api(A + '/x/msgfeed/like', { platform: 'web', ...base, ...(p ? { id: p.id, like_time: p.time } : {}) })), fresh: any[] = p ? [] : d?.latest?.items ?? [], ids = new Set(fresh.map((x) => x.id))
      l = [...fresh, ...(d?.total?.items ?? []).filter((x: any) => !ids.has(x.id))].map((x) => ({ id: String(x.id), user: x.users.map((u: any) => u.nickname).join('、') + (x.counts > x.users.length ? ` 等 ${x.counts} 人` : ''), uid: x.users[0]?.mid, time: x.like_time, isNew: ids.has(x.id), what: `赞了我的${x.item.business || '作品'}`, text: '', title: x.item.title || x.item.desc, url: x.item.uri }))
      next = d?.total?.cursor
    } else {
      const kind = a.kind, d = await steady(c, () => c.api(A + '/x/msgfeed/' + kind, { platform: 'web', ...base, ...(p ? { id: p.id, [kind === 'at' ? 'at_time' : 'reply_time']: p.time } : {}) }))
      if (!page) seen = d?.last_view_at ?? 0
      for (const x of d?.items ?? []) { const y = notice(kind, x, seen || Infinity); l.push(...(x.counts > 1 && kind === 'reply' ? (await split(c, x, y, my.mid)) : [y])) }
      l.sort((x, y) => y.time - x.time); next = d?.cursor
    }
    const ok = l.filter((x) => x.time >= from)
    out.push(...ok)
    c.progress(`${KIND[a.kind]} ${out.length} 条`)
    if (!l.length || ok.length < l.length || !next || next.is_end) break
    p = next
    await sleep(50, c.signal)
  }
  const got = out.slice(0, limit)
  return {
    text: [`${KIND[a.kind]}：${got.length} 条，新的在前。${n ? (a.kind === 'system' ? `有 ${n} 条未读，读取后仍是未读。` : `读取前有 ${n} 条未读；B 站规定一读取就清零，所以 Cilicili 里的红点会消失。`) : ''}${zone()}`,
      ...got.map((x) => a.kind === 'system' ? `\n[${when(x.time)}] ${x.title}\n${x.text}` : `\n[${when(x.time)}]${x.isNew ? ' [新]' : ''} ${x.user}（uid ${x.uid}） ${x.what}${x.title ? `《${oneLine(x.title)}》` : ''}${x.text ? `：${oneLine(x.text)}` : ''}${x.pictures?.length ? ` [图片 ${x.pictures.join(' ')}]` : ''}${x.mine ? `\n   我原来写的：${oneLine(x.mine)}` : ''}${x.merged ? `\n   （这条合并了 ${x.merged} 条，其余的没能拆出来）` : ''}${x.url ? `\n   ${x.url}${x.rpid ? ` 评论 id ${x.rpid}` : ''}` : ''}`)].join('\n'),
    data: { kind: a.kind, unreadBefore: n, items: got },
  }
}

// ---------- 我的作品收到的评论 ----------
const WORK: Record<number, string> = { 1: '视频', 11: '图文动态', 17: '动态', 12: '专栏' }, PREFIX = /^回复 ?@([^:：]+?) ?[:：]\s*/
export interface Mine { id: string; user: string; uid: number; time: number; likes: number; replies: number; text: string; pictures?: string[]; type: number; oid: string; work: string; url: string; root: string; parent: string; parentUid?: number; to?: { user?: string; text?: string }; byMe: boolean }
export const mineOf = (r: any, my: number): Mine => {
  const s = (x: unknown) => String(x ?? 0), nested = s(r.parent) !== '0', p = r.parent_info, m = PREFIX.exec(r.content?.message ?? '')
  return {
    id: s(r.rpid), user: r.member?.uname ?? '', uid: Number(r.mid), time: r.ctime, likes: r.like ?? 0, replies: r.rcount ?? 0, text: nested && m ? r.content.message.slice(m[0].length) : r.content?.message ?? '', pictures: r.content?.pictures?.map((x: any) => x.img_src),
    type: r.type, oid: s(r.oid), work: r.title || '', url: r.type === 1 ? `https://www.bilibili.com/video/${r.bvid || 'av' + r.oid}#reply${s(r.rpid)}` : r.type === 12 ? `https://www.bilibili.com/read/cv${r.oid}` : r.type === 17 ? `https://t.bilibili.com/${r.oid}` : r.dynamic_id_str && r.dynamic_id_str !== '0' ? `https://www.bilibili.com/opus/${r.dynamic_id_str}` : `（图文动态 ${r.oid}，可能已删除）`,
    root: s(r.root), parent: s(r.parent), parentUid: p?.mid ? Number(p.mid) : undefined, to: nested ? { user: m?.[1] ?? p?.member?.uname, text: p?.content?.message?.replace(PREFIX, '') } : undefined, byMe: Number(r.mid) === my,
  }
}
/** 还没回过的：不是我写的，也没有哪条我的回复指着它。楼里回别人的不算 */
export function waiting(l: Mine[], my: number): Mine[] {
  const done = new Set(l.filter((x) => x.byMe).map((x) => x.parent))
  return l.filter((x) => !x.byMe && !done.has(x.id) && (x.parent === '0' || !x.parentUid || x.parentUid === my))
}
export async function myComments(c: Ctx, a: { video?: string; kind?: 'all' | 'video' | 'post'; limit?: number; since?: string; order?: 'new' | 'likes' | 'replies'; keyword?: string; unreplied_only?: boolean }): Promise<Out> {
  const my = await me(c), from = since(a.since), limit = a.limit ?? 50, bvid = a.video ? (await info(c, a.video)).bvid : undefined
  const types = bvid ? [1] : { all: [1, 11, 17, 12], video: [1], post: [11, 17, 12] }[a.kind ?? 'all'], order = { new: 1, likes: 2, replies: 3 }[a.order ?? 'new']
  const all: Mine[] = [], seen = new Set<string>(), notes: string[] = []
  let total = 0
  // 只看没回的要多取一些再筛
  const need = a.unreplied_only ? Math.max(limit * 4, 200) : limit
  for (const type of types) for (let pn = 1, n = 0; n < need; pn++) {
    let d: any
    try { d = await steady(c, () => c.api(A + '/x/v2/reply/up/fulllist', { order, type, pn, ps: 20, charge_plus_filter: false, keyword: a.keyword || undefined, bvid })) } catch (e: any) { if (c.signal.aborted || Number(e.code) === -101) throw e; notes.push(`${WORK[type]}的评论没取全：${e.message}`); break }
    const l: any[] = d?.list ?? []
    if (pn === 1) total += d?.page?.total ?? 0
    const conv = l.map((r) => mineOf(r, my.mid)), ok = conv.filter((x) => x.time >= from && !seen.has(x.id))
    ok.forEach((x) => seen.add(x.id)); all.push(...ok); n += ok.length
    c.progress(`作品评论 ${all.length} 条`)
    if (!l.length || pn * (d.page?.size ?? 20) >= (d.page?.total ?? 0) || (order === 1 && from && conv.some((x) => x.time < from))) break
    await sleep(50, c.signal)
  }
  const key = (x: Mine) => (order === 1 ? x.time : order === 2 ? x.likes : x.replies), got = (a.unreplied_only ? waiting(all, my.mid) : all).sort((x, y) => key(y) - key(x)).slice(0, limit)
  // 动态的评论不带标题，另查一次正文开头
  const posts = [...new Map(got.filter((x) => (x.type === 11 || x.type === 17) && !x.work).map((x) => [x.type + ':' + x.oid, x])).values()].slice(0, 40)
  await Promise.all(posts.map(async (x) => {
    const d = await c.api(A + '/x/polymer/web-dynamic/v1/detail', { ...(x.type === 11 ? { rid: x.oid, type: 2 } : { id: x.oid }), features: 'itemOpusStyle' }).catch(() => null), m = d?.item?.modules?.module_dynamic, o = m?.major?.opus
    if (d) for (const y of got) if (y.type === x.type && y.oid === x.oid) { y.work = oneLine(o?.title || o?.summary?.text || m?.desc?.text || '').slice(0, 40); y.url = `https://www.bilibili.com/opus/${d.item.id_str}` }
  }))
  return {
    text: [`我的作品收到的评论：列出 ${got.length} 条${a.unreplied_only ? `（只列我还没回的，在最近 ${all.length} 条里找）` : `，符合条件的共 ${total} 条`}。${zone()}`, ...notes.map((x) => '注意：' + x),
      ...got.map((x) => `\n[${when(x.time)}] ${x.byMe ? `${x.user}（我）` : `${x.user}（uid ${x.uid}）`} 在${WORK[x.type] ?? '作品'}《${x.work || x.oid}》：${oneLine(x.text)}${x.pictures?.length ? ` [图片 ${x.pictures.join(' ')}]` : ''}${x.likes ? ` 赞${x.likes}` : ''}${x.replies ? ` 回复${x.replies}` : ''}${x.to ? `\n   回的是 ${x.to.user ?? ''}：${oneLine(x.to.text)}` : ''}\n   ${x.url} 评论 id ${x.id}`)].join('\n'),
    data: { total, notes, comments: got },
  }
}
