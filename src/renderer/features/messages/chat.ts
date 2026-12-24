/** 私信的数据层：会话、消息、未读、推送都在这里，组件只订阅 useChat。 */
import { create } from 'zustand'
import { A, ApiError, api } from '@/lib/api'
import { getMe } from '@/lib/me'
import { getSettings } from '@/lib/settings'
import { useUnread } from '@/lib/unread'
import type { MessageTab } from '@/lib/types'
import { toastError } from '@/ui'
import { hidden, mergeMsgs, summary, type Msg } from './content'

export const VC = 'https://api.vc.bilibili.com'
const REF = 'https://message.bilibili.com/'
const base = { build: 0, mobi_app: 'web' }

export interface Session {
  talker_id: number; session_type: 1 | 2; session_ts: number; top_ts: number
  unread_count: number; biz_msg_unread_count: number; ack_seqno: number | string; max_seqno: number | string
  is_follow: 0 | 1; is_dnd: 0 | 1; system_msg_type: number; group_name: string; group_cover: string
  account_info?: { name: string; pic_url: string }; last_msg?: Msg | null
}
export interface User { name: string; face: string; /** 查不到资料，name 只是兜底 */ none?: true }
export interface LocalMsg extends Msg { state?: 'sending' | 'failed'; error?: string; /** 还没上传成功的图片 */ file?: File }
export interface Thread { msgs: LocalMsg[]; more: boolean; min: number | string; max: number | string; ready: boolean; busy: boolean; error?: unknown }
interface ChatState {
  me: number; sessions: Record<string, Session>; users: Record<number, User>; threads: Record<string, Thread>
  emotes: Record<string, string>; drafts: Record<string, string>
  endTs: number; more: boolean; busy: boolean; ready: boolean; error?: unknown
  /** 正打开着的会话 */
  open: string | null; push: boolean
}
const EMPTY: ChatState = { me: 0, sessions: {}, users: {}, threads: {}, emotes: {}, drafts: {}, endTs: 0, more: true, busy: false, ready: false, error: undefined, open: null, push: false }
export const useChat = create<ChatState>(() => EMPTY)
const get = useChat.getState, set = useChat.setState
export const keyOf = (s: { session_type: number; talker_id: number }) => `${s.session_type}:${s.talker_id}`
export const idOf = (k: string) => { const [t, id] = k.split(':'); return { session_type: Number(t) as 1 | 2, talker_id: Number(id) } }
const BLANK: Thread = { msgs: [], more: true, min: 0, max: 0, ready: false, busy: false }
const patchThread = (k: string, p: Partial<Thread>) => set((s) => ({ threads: { ...s.threads, [k]: { ...(s.threads[k] ?? BLANK), ...p } } }))
const patchSession = (k: string, p: Partial<Session>) => set((s) => (s.sessions[k] ? { sessions: { ...s.sessions, [k]: { ...s.sessions[k], ...p } } } : s))
/** 切换账号后，旧账号还在路上的请求不能写进来 */
let epoch = 0

export const sorted = (m: Record<string, Session>) => Object.values(m).sort((a, b) => b.top_ts - a.top_ts || b.session_ts - a.session_ts)
/** 官方号和 UP 主的投稿推送：不是人在说话 */
export const isFeed = (s: Session) => s.system_msg_type > 0 || (s.session_type === 1 && [10, 11, 13].includes(s.last_msg?.msg_type ?? 0) && !s.unread_count)
export const titleOf = (s: { talker_id: number; session_type: number; group_name?: string; account_info?: Session['account_info'] }, users: Record<number, User>) =>
  s.session_type === 2 ? s.group_name || '群聊' : (!users[s.talker_id]?.none && users[s.talker_id]?.name) || s.account_info?.name || users[s.talker_id]?.name || ''
export const faceOf = (s: { talker_id: number; session_type: number; group_cover?: string; account_info?: Session['account_info'] }, users: Record<number, User>) =>
  s.session_type === 2 ? s.group_cover : users[s.talker_id]?.face || s.account_info?.pic_url

// ---------- 昵称头像 ----------
const asked = new Set<number>()
export async function loadUsers(ids: number[]) {
  // 官方号查不到，用会话自带的 account_info；新用户的 uid 也有 16 位，不能按大小判断
  const miss = [...new Set(ids)].filter((i) => i > 0 && !get().users[i] && !asked.has(i))
  miss.forEach((i) => asked.add(i))
  for (let i = 0; i < miss.length; i += 40) {
    const part = miss.slice(i, i + 40)
    try {
      const d = await api.get<Record<string, User>>(A + '/x/polymer/pc-electron/v1/user/cards', { uids: part.join(','), ...base })
      set((s) => ({ users: { ...s.users, ...Object.fromEntries(Object.entries(d ?? {}).map(([k, v]) => [k, { name: v.name, face: v.face }])), ...Object.fromEntries(part.filter((x) => !d?.[x]).map((x) => [x, { name: '用户 ' + x, face: '', none: true as const }])) } }))
    } catch { part.forEach((x) => asked.delete(x)) }
  }
}
export const addUser = (mid: number, u: User) => set((s) => ({ users: { ...s.users, [mid]: u } }))

// ---------- 会话列表 ----------
/** 见过的最新会话时间（微秒）。没打开过消息页时从启动时刻算起，只用来发现新消息 */
let newest = Date.now() * 1000
function putSessions(list: Session[]) {
  if (!list.length) return
  const { sessions, open } = get(), next = { ...sessions }
  for (const s of list) {
    if (!s.talker_id) continue
    const k = keyOf(s), done = acked.get(k)
    // 刚看过的会话，服务器可能还没来得及更新
    if ((done && BigInt(s.max_seqno || 0) <= done) || (k === open && document.hasFocus())) { s.unread_count = 0; s.biz_msg_unread_count = 0 }
    next[k] = { ...next[k], ...s }
    newest = Math.max(newest, s.session_ts)
  }
  set({ sessions: next })
  void loadUsers(list.filter((s) => s.session_type === 1 && !s.account_info).map((s) => s.talker_id))
}
export async function loadSessions(first = false) {
  const st = get(), e = epoch
  if (st.busy || (!first && !st.more)) return
  set({ busy: true, error: undefined })
  try {
    if (!st.me) { const me = await getMe(); if (e !== epoch) return; if (!me.isLogin) throw new ApiError(-101, '需要登录'); set({ me: me.mid }) }
    const d = await api.get(VC + '/session_svr/v1/session_svr/get_sessions', { session_type: 1, group_fold: 0, unfollow_fold: 0, sort_rule: 2, size: 20, end_ts: first ? undefined : st.endTs || undefined, ...base }, { wbi: true, referer: REF })
    if (e !== epoch) return
    const list: Session[] = d?.session_list ?? []
    putSessions(list)
    // 置顶的排在最前但时间可能很旧，翻页用本页非置顶里最早的
    const ts = list.filter((s) => !s.top_ts).map((s) => s.session_ts)
    const endTs = ts.length ? Math.min(...ts) : list.at(-1)?.session_ts ?? 0
    set({ ready: true, busy: false, endTs, more: d?.has_more === 1 && !!list.length && endTs !== st.endTs })
  } catch (error) { if (e === epoch) set({ busy: false, error }) }
}
/** 从别处（如 UP 主空间）点"发私信"进来，列表里还没有这个会话 */
export async function ensureSession(talker: number): Promise<void> {
  const k = '1:' + talker
  if (get().sessions[k] || get().sessions['2:' + talker]) return
  void loadUsers([talker])
  const s = await api.get<Session>(VC + '/session_svr/v1/session_svr/session_detail', { talker_id: talker, session_type: 1, ...base }, { referer: REF }).catch(() => null)
  if (s?.talker_id && s.last_msg?.msg_key) putSessions([s])
}

// ---------- 消息 ----------
const fetchMsgs = (k: string, p: Record<string, unknown>) => { const { talker_id, session_type } = idOf(k); return api.get(VC + '/svr_sync/v1/svr_sync/fetch_session_msgs', { talker_id, session_type, size: 30, sender_device_id: 1, ...base, ...p }, { wbi: true, referer: REF }) }
function absorb(k: string, d: any): LocalMsg[] {
  const list: LocalMsg[] = d?.messages ?? []
  if (d?.e_infos?.length) set((s) => ({ emotes: { ...s.emotes, ...Object.fromEntries(d.e_infos.map((x: any) => [x.text, x.url])) } }))
  if (k.startsWith('2:')) void loadUsers(list.map((m) => m.sender_uid))
  return list
}
/** 首屏或往上翻 */
export async function loadOlder(k: string) {
  const t = get().threads[k] ?? BLANK, e = epoch
  if (t.busy || !t.more) return
  patchThread(k, { busy: true, error: undefined })
  try {
    const d = await fetchMsgs(k, t.ready ? { end_seqno: t.min } : {})
    if (e !== epoch) return
    const list = absorb(k, d), cur = get().threads[k] ?? BLANK
    patchThread(k, { msgs: mergeMsgs(cur.msgs, list), more: d?.has_more === 1 && !!list.length, min: d?.min_seqno ?? cur.min, max: cur.ready ? cur.max : d?.max_seqno ?? 0, ready: true, busy: false })
  } catch (error) { if (e === epoch) patchThread(k, { busy: false, error }) }
}
const pulling = new Set<string>()
/** 拉比手头更新的消息 */
export async function loadNewer(k: string) {
  const e = epoch
  if (!get().threads[k]?.ready || pulling.has(k)) return
  pulling.add(k)
  try {
    for (let i = 0; i < 5; i++) {
      const max = get().threads[k].max
      const d = await fetchMsgs(k, { begin_seqno: max })
      if (e !== epoch) return
      const list = absorb(k, d)
      if (!list.length) return
      patchThread(k, { msgs: mergeMsgs(get().threads[k].msgs, list), max: d.max_seqno || max })
      if (d.has_more !== 1 || String(d.max_seqno) === String(max)) return
    }
  } catch { /* 下一次轮询会补上 */ } finally { pulling.delete(k) }
}

// ---------- 已读 ----------
const acked = new Map<string, bigint>()
export function markRead(k: string) {
  const s = get().sessions[k]
  if (!s) return
  const max = BigInt(s.max_seqno || 0), n = s.unread_count
  if (!n && !s.biz_msg_unread_count && BigInt(s.ack_seqno || 0) >= max) return
  if ((acked.get(k) ?? -1n) >= max) return
  acked.set(k, max)
  patchSession(k, { unread_count: 0, biz_msg_unread_count: 0 })
  if (n && !s.is_dnd && !isFeed(s)) setUnread({ chat: Math.max(0, useUnread.getState().chat - n) })
  api.post(VC + '/session_svr/v1/session_svr/update_ack', { ...idOf(k), ack_seqno: s.max_seqno, ...base }, { referer: REF })
    .then(() => patchSession(k, { ack_seqno: s.max_seqno }), () => {})
}

// ---------- 发送 ----------
let dev: Promise<string> | null = null
const deviceId = (mid: number) => (dev ??= (async () => {
  const k = 'messages.dev.' + mid, old = await window.bili.store.get<string>(k)
  if (old) return old
  const id = crypto.randomUUID().toUpperCase()
  await window.bili.store.set(k, id)
  return id
})())
async function rawSend(k: string, msg_type: number, content: string) {
  const { me, emotes } = get(), { talker_id, session_type } = idOf(k), id = await deviceId(me)
  return api.post<{ msg_key: string; e_infos?: { text: string; url: string }[] }>(VC + '/web_im/v1/web_im/send_msg', {
    'msg[sender_uid]': me, 'msg[receiver_id]': talker_id, 'msg[receiver_type]': session_type, 'msg[msg_type]': msg_type, 'msg[msg_status]': 0, 'msg[content]': content,
    'msg[new_face_version]': msg_type === 1 && (content.match(/\[[^[\]]+\]/g) ?? []).some((x) => emotes[x]) ? 1 : 0, 'msg[dev_id]': id, 'msg[timestamp]': Math.floor(Date.now() / 1000), from_firework: 0, ...base,
  }, { wbi: true, params: { w_sender_uid: me, w_receiver_id: talker_id, w_dev_id: id }, referer: REF })
}
let lid = 0
const patchMsg = (k: string, key: string, p: Partial<LocalMsg>) => patchThread(k, { msgs: get().threads[k].msgs.map((m) => (m.msg_key === key ? { ...m, ...p } : m)) })
export const dropMsg = (k: string, key: string | number) => patchThread(k, { msgs: get().threads[k].msgs.filter((m) => m.msg_key !== key) })
/** 按顺序发，避免后发的先到 */
let line: Promise<unknown> = Promise.resolve()
function deliver(k: string, m: LocalMsg) {
  const key = String(m.msg_key), e = epoch
  line = line.then(async () => {
    try {
      let content = m.content
      if (m.file) {
        const d = await api.post(A + '/x/dynamic/feed/draw/upload_bfs', undefined, { multipart: { file_up: { bytes: await m.file.arrayBuffer(), name: m.file.name || 'image.png', type: m.file.type }, biz: 'im' }, referer: REF, timeout: 60000 })
        content = JSON.stringify({ url: d.image_url, width: d.image_width, height: d.image_height, imageType: m.file.type.replace('image/', ''), size: d.img_size, original: 1 })
        patchMsg(k, key, { content, file: undefined }) // 重试时不用再传一遍
      }
      const r = await rawSend(k, m.msg_type, content)
      if (e !== epoch) return
      if (r?.e_infos?.length) set((s) => ({ emotes: { ...s.emotes, ...Object.fromEntries(r.e_infos!.map((x) => [x.text, x.url])) } }))
      patchMsg(k, key, { state: undefined, msg_key: String(r.msg_key) })
      await loadNewer(k)
      void syncSessions()
    } catch (err) { if (e === epoch) patchMsg(k, key, { state: 'failed', error: err instanceof Error ? err.message : String(err) }) }
  })
}
function add(k: string, msg_type: number, content: string, file?: File) {
  const { talker_id, session_type } = idOf(k)
  const m: LocalMsg = { sender_uid: get().me, receiver_type: session_type, receiver_id: talker_id, msg_type, content, msg_seqno: 0, msg_key: `local-${++lid}`, timestamp: Math.floor(Date.now() / 1000), msg_status: 0, msg_source: 0, state: 'sending', file }
  patchThread(k, { msgs: [...(get().threads[k]?.msgs ?? []), m] })
  deliver(k, m)
}
export const sendText = (k: string, text: string) => add(k, 1, JSON.stringify({ content: text }))
export async function sendImage(k: string, file: File) {
  const url = URL.createObjectURL(file)
  const size = await createImageBitmap(file).then((b) => { const r = { width: b.width, height: b.height }; b.close(); return r }, () => ({ width: 240, height: 180 }))
  add(k, 2, JSON.stringify({ url, ...size }), file)
}
export function resend(k: string, key: string | number) {
  const m = get().threads[k]?.msgs.find((x) => x.msg_key === key)
  if (!m || m.state !== 'failed') return
  dropMsg(k, key)
  const next: LocalMsg = { ...m, msg_key: `local-${++lid}`, state: 'sending', error: undefined, timestamp: Math.floor(Date.now() / 1000) }
  patchThread(k, { msgs: [...get().threads[k].msgs, next] })
  deliver(k, next)
}
export async function recall(k: string, m: Msg) {
  patchMsg(k, String(m.msg_key), { msg_status: 1 })
  try { await rawSend(k, 5, String(m.msg_key)); void loadNewer(k) } catch (e) { patchMsg(k, String(m.msg_key), { msg_status: 0 }); toastError(e) }
}

// ---------- 会话操作：先改界面，失败再改回来 ----------
const act = (path: string, form: Record<string, unknown>) => api.post(VC + path, { ...form, ...base }, { referer: REF })
export async function setTop(s: Session, on: boolean) {
  const k = keyOf(s), old = s.top_ts
  patchSession(k, { top_ts: on ? Date.now() * 1000 : 0 })
  try { await act('/session_svr/v1/session_svr/set_top', { ...idOf(k), op_type: on ? 0 : 1 }) } catch (e) { patchSession(k, { top_ts: old }); toastError(e) }
}
export async function setDnd(s: Session, on: boolean) {
  const k = keyOf(s)
  patchSession(k, { is_dnd: on ? 1 : 0 })
  try { await act('/link_setting/v1/link_setting/set_msg_dnd', { uid: get().me, [s.session_type === 2 ? 'dnd_group_id' : 'dnd_uid']: s.talker_id, setting: on ? 1 : 0 }) } catch (e) { patchSession(k, { is_dnd: s.is_dnd }); toastError(e) }
}
export async function removeSession(s: Session): Promise<boolean> {
  const k = keyOf(s), { [k]: _, ...rest } = get().sessions
  set({ sessions: rest })
  try {
    await act('/session_svr/v1/session_svr/remove_session', idOf(k))
    if (s.unread_count && !s.is_dnd && !isFeed(s)) setUnread({ chat: Math.max(0, useUnread.getState().chat - s.unread_count) })
    return true
  } catch (e) { set((x) => ({ sessions: { ...x.sessions, [k]: s } })); toastError(e); return false }
}

// ---------- 未读数 ----------
type Counts = Record<MessageTab, number>
/** 系统通知"只提示不计数"时，不加到侧栏的总数里 */
let dotOnly = false
export function setUnread(p: Partial<Counts>) {
  useUnread.setState((s) => { const n = { ...s, ...p }; return { ...n, total: n.chat + n.reply + n.at + n.like + (dotOnly ? 0 : n.system) } })
}
let known: Counts | null = null
/** 上次核对过的私信总未读。总数没变就不再翻会话，轮询不多发请求 */
let checked = -1
const unreadIn = (f: (s: Session) => boolean) => Object.values(get().sessions).reduce((n, s) => n + (!s.is_dnd && f(s) ? s.unread_count : 0), 0)
/** 总数和手里的会话对不上（刚启动，或在手机上读过）：重新拉最近几页，直到对上。不动列表自己的翻页位置 */
async function recount(total: number) {
  const e = epoch
  let end: number | undefined
  for (let i = 0; i < 3; i++) {
    const d = await api.get(VC + '/session_svr/v1/session_svr/get_sessions', { session_type: 1, group_fold: 0, unfollow_fold: 0, sort_rule: 2, size: 20, end_ts: end, ...base }, { wbi: true, referer: REF }).catch(() => null)
    const list: Session[] = d?.session_list ?? []
    if (e !== epoch || !list.length) return
    putSessions(list)
    if (d.has_more !== 1 || unreadIn(() => true) === total) return
    const ts = list.filter((s) => !s.top_ts).map((s) => s.session_ts)
    if (!ts.length) return
    end = Math.min(...ts)
  }
}
const LABEL = { reply: '条新回复', at: '条 @ 你的消息' }
async function syncUnread() {
  const e = epoch
  const [c, f] = await Promise.all([
    api.get(VC + '/session_svr/v1/session_svr/single_unread', { unread_type: 0, show_unfollow_list: 1, show_dustbin: 1, ...base }, { referer: REF }),
    api.get(VC + '/x/im/web/msgfeed/unread', base, { referer: REF }),
  ])
  if (e !== epoch) return
  // 推送和官方号不算未读：总数里混着它们，得按会话减掉
  const total = (c.follow_unread ?? 0) + (c.unfollow_unread ?? 0)
  if (total && total !== checked && total !== unreadIn(() => true)) await recount(total)
  if (e !== epoch) return
  checked = total
  const n: Counts = { chat: Math.max(0, total - unreadIn(isFeed)), reply: f.reply ?? 0, at: f.at ?? 0, like: f.like ?? 0, system: f.sys_msg ?? 0 }
  dotOnly = f.sys_msg_style === 1
  setUnread(n)
  for (const k of ['reply', 'at'] as const) if (known && n[k] > known[k]) notify('消息', `收到 ${n[k] - known[k]} ${LABEL[k]}`, { tab: k })
  known = n
}
const told = new Map<string, number>()
export async function syncSessions() {
  const e = epoch
  const d = await api.get(VC + '/session_svr/v1/session_svr/new_sessions', { begin_ts: newest, ...base }, { wbi: true, referer: REF })
  if (e !== epoch) return
  const list: Session[] = d?.session_list ?? []
  if (!list.length) return
  checked = -1 // 有新消息就重新核对一次未读
  putSessions(list)
  const { me } = get()
  const fresh = list.filter((s) => s.unread_count > 0 && !s.is_dnd && !isFeed(s) && s.last_msg && !hidden(s.last_msg) && s.last_msg.sender_uid !== me && (told.get(keyOf(s)) ?? 0) < s.session_ts)
  if (!fresh.length || document.hasFocus()) return
  await loadUsers(fresh.map((s) => s.talker_id))
  for (const s of fresh.slice(0, 3)) { told.set(keyOf(s), s.session_ts); notify(titleOf(s, get().users) || '新私信', summary(s.last_msg, me), { tab: 'chat', talker: s.talker_id }) }
}
function notify(title: string, text: string, route: { tab: MessageTab; talker?: number }) {
  if (getSettings().notifyMessages && !document.hasFocus()) void window.bili.invoke('push:notify', { title, body: text, route }).catch(() => {})
}

/** 全部同步一遍：未读、会话、开着的聊天。各自失败互不影响，下一轮再来 */
export async function sync() {
  const me = await getMe().catch(() => null)
  if (!me?.isLogin) return
  if (get().me !== me.mid) set({ me: me.mid })
  const { open } = get()
  // 先有会话再算未读：未读要按会话扣掉推送
  await Promise.allSettled([syncSessions().catch(() => {}).then(syncUnread), open ? loadNewer(open) : null])
}
export function reset() {
  epoch++; known = null; checked = -1; dev = null; newest = Date.now() * 1000
  acked.clear(); told.clear(); asked.clear(); pulling.clear()
  set({ ...EMPTY, push: get().push }); setUnread({ chat: 0, reply: 0, at: 0, like: 0, system: 0 })
}
