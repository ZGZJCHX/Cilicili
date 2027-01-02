/** 常驻：记着更新状态；新版在下载、准备好或没下成时，在左下角给一个小提示，不点就一直留着 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import { X } from 'lucide-react'
import type { UpdateState } from '@shared/ipc'
import { IS_PLAYER, useRoute } from '@/lib/nav'
import { Button, IconButton, confirm, cx, toastError, useGhost } from '@/ui'
import s from './update.module.css'

export const useUpdate = create<UpdateState>(() => ({ phase: 'idle' }))
if (!IS_PLAYER) {
  window.bili.on('update:state', (u: UpdateState) => useUpdate.setState(u, true))
  void window.bili.invoke<UpdateState>('update:state').then((u) => useUpdate.setState(u, true), () => {})
}

/** 去掉 Electron 给错误加的英文前缀 */
const call = (a: string) => window.bili.invoke<void>('update:' + a).catch((e) => { throw new Error(String(e?.message ?? e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '')) })
async function restart() {
  const up = await window.bili.invoke<{ state: string }[]>('upload:list').catch(() => [])
  if (up.some((t) => ['waiting', 'preparing', 'uploading', 'merging'].includes(t.state)) && !(await confirm({ title: '还有视频在上传', body: '重启会中断上传，打开后可以接着传。', ok: '仍要重启' }))) return
  await call('install')
}
/** 每种状态下按钮写什么、做什么 */
const check = { label: '检查更新', run: () => call('check') }
export const UPDATE = { idle: check, checking: check, latest: check, error: check, downloading: { label: '下载中', run: async () => {} }, found: { label: '下载更新', run: () => call('download') }, page: { label: '去下载', run: () => call('page') }, ready: { label: '重启更新', run: restart } }

/** 免安装版关掉提示后，同一版不再提醒；已下载好的下次启动还会提醒 */
const SKIP = 'update-skip'
/** 单独一个组件：离场的替身要在整个卸载时才留得下来 */
function Card({ children }: { children: ReactNode }) { const box = useRef<HTMLDivElement>(null); useGhost(box); return <div ref={box} className={cx('float', s.card)} role="status">{children}</div> }
function Ready() {
  const u = useUpdate(), route = useRoute(), [closed, close] = useState<string>()
  const page = u.phase === 'found' && !u.installable
  useEffect(() => { if (page) void window.bili.store.get<string>(SKIP).then((v) => v && close(v)) }, [page])
  // 设置页“通用”里已经有同一个按钮
  const here = route.name === 'settings' && (route.params.section ?? 'general') === 'general'
  const loading = u.phase === 'downloading', broken = u.phase === 'error' && !!u.version, key = page ? u.version : u.phase + u.version
  const show = (u.phase === 'ready' || page || loading || broken) && !here && closed !== key
  if (!show) return null
  const act = page ? UPDATE.page : broken ? { label: '重试', run: UPDATE.found.run } : loading ? null : UPDATE.ready, done = () => { close(key); if (page) void window.bili.store.set(SKIP, u.version).catch(() => {}) }
  return <Card>
    <span className="num">{page ? `有新版 ${u.version}` : loading ? `正在下载新版 ${u.version}　${Math.floor((u.progress ?? 0) * 100)}%` : broken ? `新版 ${u.version} 没下载完` : `新版 ${u.version} 已准备好`}</span>
    {act && <Button small kind="primary" onClick={() => { if (page) done(); act.run().catch(toastError) }}>{act.label}</Button>}
    <IconButton small label="以后再说" onClick={done}><X size={16} /></IconButton>
  </Card>
}
export default function UpdateGlobal() { return IS_PLAYER ? null : <Ready /> }
