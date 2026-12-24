/** 上传任务（主进程推送）和投稿草稿（自动存盘）。都放在组件外面，切页面不丢 */
import { create } from 'zustand'
import type { ApiResponse } from '@shared/ipc'
import type { UploadTask } from '../../../main/features/_upload-core'
import { api, M } from '@/lib/api'
import { toastError } from '@/ui'
import { blank, fromView, type Form, type Part, type View } from './payload'

export type { UploadTask }
export const VIDEO_TYPES = '.mp4,.mkv,.mov,.m4v,.flv,.avi,.wmv,.webm,.mpg,.mpeg,.mpeg4,.ts,.rm,.rmvb'
export const useUploads = create<{ tasks: UploadTask[]; ready: boolean }>(() => ({ tasks: [], ready: false }))
window.bili.on('upload:changed', (tasks: UploadTask[]) => useUploads.setState({ tasks, ready: true }))
void window.bili.invoke<UploadTask[]>('upload:list').then((tasks) => useUploads.setState({ tasks, ready: true }), () => useUploads.setState({ ready: true }))
export const uploads = {
  pause: (id: string) => window.bili.invoke('upload:pause', id).catch(toastError),
  resume: (id: string) => window.bili.invoke('upload:resume', id).catch(toastError),
  remove: (ids: string[]) => (ids.length ? window.bili.invoke('upload:remove', ids).catch(toastError) : undefined),
  submit: (kind: 'add' | 'edit', body: object) => window.bili.invoke<ApiResponse>('upload:submit', kind, body),
}

/** 这次打开期间选过的本地文件，截封面用；重启后只剩路径，要重新选 */
export const files = new Map<string, File>()
/** 封面原图，用来重新取景 */
export const sources = new Map<string, ImageBitmap>()

export interface Draft { form: Form; view?: View; savedAt: number; /** 编辑稿件时：恢复了上次没提交的修改 */ restored?: boolean }
type Key = string
export const NEW: Key = 'new'
export const useDrafts = create<Record<Key, Draft>>(() => ({}))
const disk = (k: Key) => (k === NEW ? 'creator-draft' : 'creator-draft-' + k)
const timers = new Map<Key, number>()
const persist = (k: Key) => { const d = useDrafts.getState()[k]; if (d) void window.bili.store.set(disk(k), { form: d.form, savedAt: d.savedAt }).catch(toastError) }

export function patch(k: Key, p: Partial<Form> | ((f: Form) => Partial<Form>)) {
  const d = useDrafts.getState()[k]
  if (!d) return
  const form = { ...d.form, ...(typeof p === 'function' ? p(d.form) : p) }
  useDrafts.setState({ [k]: { ...d, form, savedAt: Date.now() } })
  clearTimeout(timers.get(k)); timers.set(k, window.setTimeout(() => persist(k), 500))
}
/** 读草稿；编辑稿件时先取原信息 */
export async function open(k: Key): Promise<void> {
  if (useDrafts.getState()[k]) return
  const saved = await window.bili.store.get<{ form?: Form; savedAt: number }>(disk(k))
  if (k === NEW) {
    if (!useDrafts.getState()[k]) useDrafts.setState({ [k]: { form: { ...blank(), ...saved?.form }, savedAt: saved?.savedAt ?? 0 } })
    return
  }
  const view = await api.get<View>(M + '/x/vupre/web/archive/view', { bvid: k, topic_grey: 1 }, { referer: M + '/' })
  if (!useDrafts.getState()[k]) useDrafts.setState({ [k]: { view, form: saved?.form ?? fromView(view), savedAt: saved?.savedAt ?? 0, restored: !!saved?.form } })
}
const taskIds = (f: Form) => f.parts.flatMap((p) => (p.taskId ? [p.taskId] : []))
/** 清掉草稿和它的上传任务。编辑时回到稿件原样 */
export function discard(k: Key) {
  clearTimeout(timers.get(k))
  const d = useDrafts.getState()[k]
  if (d) void uploads.remove(taskIds(d.form))
  void window.bili.store.set(disk(k), null)
  if (d?.view) useDrafts.setState({ [k]: { view: d.view, form: fromView(d.view), savedAt: 0 } })
  else useDrafts.setState({ [k]: { form: blank(), savedAt: 0 } })
}
/** 提交成功后忘掉这份草稿，下次编辑重新读 */
export function forget(k: Key) {
  discard(k)
  if (k !== NEW) { const { [k]: _, ...rest } = useDrafts.getState(); useDrafts.setState(rest, true) }
}

const pathOf = (f: File) => window.bili.filePath(f)
const stem = (n: string) => n.replace(/\.[^.]+$/, '')
/** 选中文件就开始上传，并挂到草稿的分P上。replace = 给这个分P换源 */
export async function addFiles(k: Key, list: File[], maxBytes: number, replace?: string) {
  const ok = list.filter((f) => VIDEO_TYPES.split(',').some((x) => f.name.toLowerCase().endsWith(x)))
  if (!ok.length) return toastError(new Error('这不是能投稿的视频格式'))
  const big = ok.find((f) => f.size > maxBytes)
  if (big) return toastError(new Error(`${big.name} 超过了单个视频 ${Math.round(maxBytes / 2 ** 30)}GB 的上限`))
  const use = replace ? ok.slice(0, 1) : ok, paths = use.map(pathOf)
  if (paths.some((p) => !p)) return toastError(new Error('读不到文件位置，请从文件夹里选择视频'))
  try {
    const tasks = await window.bili.invoke<UploadTask[]>('upload:add', paths)
    useUploads.setState((s) => ({ tasks: [...s.tasks, ...tasks.filter((t) => !s.tasks.some((x) => x.id === t.id))] }))
    tasks.forEach((t, i) => files.set(t.path, use[i]))
    patch(k, (f) => {
      if (replace) {
        const old = f.parts.find((p) => p.key === replace)
        if (old?.taskId) void uploads.remove([old.taskId])
        return { parts: f.parts.map((p) => (p.key === replace ? { ...p, taskId: tasks[0].id } : p)) }
      }
      const add: Part[] = tasks.map((t) => ({ key: t.id, title: [...stem(t.name)].slice(0, 80).join(''), taskId: t.id }))
      return { parts: [...f.parts, ...add], ...(f.title.trim() ? {} : { title: add[0].title }) }
    })
  } catch (e) { toastError(e instanceof Error ? new Error(e.message.replace(/^.*?Error: /, '')) : e) }
}
export function removePart(k: Key, p: Part) {
  if (p.taskId) void uploads.remove([p.taskId])
  patch(k, (f) => ({ parts: f.parts.filter((x) => x.key !== p.key) }))
}
export const ACTIVE = ['waiting', 'preparing', 'uploading', 'merging']
/** 剩余秒数；速度还没稳定时返回 null */
export const eta = (t: { size: number; sent: number; speed: number }) => (t.speed > 1024 ? Math.ceil((t.size - t.sent) / t.speed) : null)
export const bytes = (n: number) => (n >= 2 ** 30 ? (n / 2 ** 30).toFixed(2) + ' GB' : n >= 2 ** 20 ? (n / 2 ** 20).toFixed(n >= 100 * 2 ** 20 ? 0 : 1) + ' MB' : Math.ceil(n / 1024) + ' KB')
export const left = (s: number) => (s < 60 ? `剩 ${s} 秒` : s < 3600 ? `剩 ${Math.ceil(s / 60)} 分钟` : `剩 ${Math.floor(s / 3600)} 小时 ${Math.ceil((s % 3600) / 60)} 分`)
