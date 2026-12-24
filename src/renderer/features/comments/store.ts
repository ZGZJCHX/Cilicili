/** 一个评论区实例里的本地改动：赞踩、删除、新发的、置顶。叠在接口数据之上，只有受影响的那条重绘。 */
import { createContext, useContext } from 'react'
import { createStore, useStore, type StoreApi } from 'zustand'
import { A, api, ApiError } from '@/lib/api'
import { confirm, toast, toastError } from '@/ui'
import type { Picture, Reply } from './types'

export interface Local {
  vote: Record<string, { action: number; like: number }>
  gone: Record<string, true>
  roots: Reply[]
  subs: Record<string, Reply[]>
  /** undefined = 用接口给的置顶 */
  top?: Reply | null
}
export const makeStore = () => createStore<Local>(() => ({ vote: {}, gone: {}, roots: [], subs: {} }))

export interface Ctx {
  oid: string; type: number; upMid: number; myMid: number
  store: StoreApi<Local>
  /** 一行大约几个字：窄栏里同样的字数更早折叠 */
  cols: number
  onSeek?(sec: number, p?: number): void
  showDialog(r: Reply): void
  report(r: Reply): void
}
export const CommentsCtx = createContext<Ctx>(null!)
export const useCtx = () => useContext(CommentsCtx)
export const useLocal = <T,>(sel: (s: Local) => T) => useStore(useCtx().store, sel)

/** 没登录就弹扫码，返回 false */
export const loggedIn = (c: Ctx) => { if (c.myMid) return true; window.dispatchEvent(new Event('app:login')); return false }

/** action: 1 赞 2 踩。再点一次取消 */
export async function vote(c: Ctx, r: Reply, kind: 1 | 2) {
  if (!loggedIn(c)) return
  const prev = c.store.getState().vote[r.rpid_str] ?? { action: r.action, like: r.like }
  const action = prev.action === kind ? 0 : kind
  const like = prev.like + (action === 1 ? 1 : 0) - (prev.action === 1 ? 1 : 0)
  const set = (v: { action: number; like: number }) => c.store.setState((s) => ({ vote: { ...s.vote, [r.rpid_str]: v } }))
  set({ action, like })
  try { await api.post(A + (kind === 1 ? '/x/v2/reply/action' : '/x/v2/reply/hate'), { type: c.type, oid: c.oid, rpid: r.rpid_str, action: action === kind ? 1 : 0 }) } catch (e) { set(prev); toastError(e) }
}
export async function remove(c: Ctx, r: Reply, near?: HTMLElement) {
  if (!(await confirm({ title: '删除这条评论？', body: r.root_str === '0' && r.rcount > 0 ? `下面的 ${r.rcount} 条回复会一起消失，不能恢复。` : '删除后不能恢复。', near, ok: '删除', danger: true }))) return
  const set = (on: boolean) => c.store.setState((s) => { const gone = { ...s.gone }; if (on) gone[r.rpid_str] = true; else delete gone[r.rpid_str]; return { gone } })
  set(true)
  try { await api.post(A + '/x/v2/reply/del', { type: c.type, oid: c.oid, rpid: r.rpid_str }) } catch (e) { set(false); toastError(e) }
}
export async function pin(c: Ctx, r: Reply, on: boolean) {
  const prev = c.store.getState().top
  c.store.setState({ top: on ? { ...r, reply_control: { ...r.reply_control, is_up_top: true } } : null })
  try { await api.post(A + '/x/v2/reply/top', { type: c.type, oid: c.oid, rpid: r.rpid_str, action: on ? 1 : 0 }); toast(on ? '已置顶' : '已取消置顶') } catch (e) { c.store.setState({ top: prev }); toastError(e) }
}

export interface Draft { text: string; pictures: Picture[]; atMap: Record<string, number> }
const SEND_ERR: Record<number, string> = { 12015: '发得太频繁，或需要验证码。过一会儿再试', 12074: '需要先改昵称才能评论', 61001: '需要先绑定手机号才能评论', 12002: '评论区已关闭', 12061: '评论区已关闭' }
/** 发表或回复。成功后插进本地列表；失败抛错，输入框保留内容 */
export async function send(c: Ctx, d: Draft, root?: Reply, target?: Reply) {
  const nested = root && target && target.rpid_str !== root.rpid_str
  const at = { ...d.atMap }
  if (nested) at[target.member.uname] = Number(target.member.mid)
  const form: Record<string, unknown> = { type: c.type, oid: c.oid, message: nested ? `回复 @${target.member.uname} :${d.text}` : d.text, plat: 1, gaia_source: 'main_web' }
  if (root) { form.root = root.rpid_str; form.parent = (target ?? root).rpid_str }
  if (Object.keys(at).length) form.at_name_to_mid = JSON.stringify(at)
  if (d.pictures.length) form.pictures = JSON.stringify(d.pictures)
  let data: { reply?: Reply; success_toast?: string }
  try { data = await api.post(A + '/x/v2/reply/add', form, { wbi: true }) } catch (e) {
    throw e instanceof ApiError && SEND_ERR[e.code] ? new ApiError(e.code, SEND_ERR[e.code]) : e
  }
  const r = data.reply
  if (r) c.store.setState((s) => (root ? { subs: { ...s.subs, [root.rpid_str]: [...(s.subs[root.rpid_str] ?? []), r] } } : { roots: [r, ...s.roots] }))
  // 新评论就出现在眼前，不用再说一遍；只有要审核之类的情况才提示
  if (!r) toast(data.success_toast || '已提交，稍后显示')
  else if (data.success_toast && !/成功/.test(data.success_toast)) toast(data.success_toast)
}
export async function uploadPicture(file: Blob, name: string): Promise<Picture> {
  const d = await api.post<{ image_url: string; image_width: number; image_height: number; img_size?: number }>(A + '/x/dynamic/feed/draw/upload_bfs', undefined, { multipart: { file_up: { bytes: await file.arrayBuffer(), name, type: file.type }, biz: 'new_dyn', category: 'daily' }, timeout: 60000 })
  return { img_src: d.image_url, img_width: d.image_width, img_height: d.image_height, img_size: d.img_size ?? file.size / 1024 }
}
