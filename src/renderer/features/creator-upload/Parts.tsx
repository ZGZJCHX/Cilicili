import { useRef } from 'react'
import { CircleCheck, EllipsisVertical, Pause, Play, Plus, RotateCw, Upload, X } from 'lucide-react'
import { Button, IconButton, confirm, cx, openMenu, type MenuItem } from '@/ui'
import { duration } from '@/lib/format'
import type { Part, View } from './payload'
import { VIDEO_TYPES, bytes, eta, left, patch, removePart, uploads, useUploads, type UploadTask } from './store'
import s from './upload.module.css'

const line = (t: UploadTask) => {
  const e = eta(t)
  return { waiting: '排队中', preparing: '正在选线路', merging: '正在合并', paused: `已暂停，传了 ${pct(t)}`, done: '上传完成', error: t.error ?? '上传失败', uploading: ['上传中 ' + pct(t), t.speed > 1024 && bytes(t.speed) + '/s', e !== null && left(e)].filter(Boolean).join('　') }[t.state]
}
export const pct = (t: { sent: number; size: number }) => Math.floor((t.sent / (t.size || 1)) * 100) + '%'

export function Parts({ k, parts, view, bad, maxGB, onFiles, over }: { k: string; parts: Part[]; view?: View; bad?: string; maxGB: number; over: boolean; onFiles(f: File[], replace?: string): void }) {
  const pick = useRef<HTMLInputElement>(null), target = useRef<string | undefined>(undefined), tasks = useUploads((x) => x.tasks), ready = useUploads((x) => x.ready)
  const rule = view?.replace_check
  const choose = (replace?: string) => { target.current = replace; pick.current!.multiple = !replace; pick.current!.click() }
  const swap = (i: number, j: number) => patch(k, (f) => { const p = [...f.parts]; [p[i], p[j]] = [p[j], p[i]]; return { parts: p } })
  const remove = async (p: Part, t?: UploadTask) => { if ((t && t.state !== 'done' && t.sent > 0) || p.origin || t?.state === 'done') { if (!(await confirm({ title: `移除“${p.title || t?.name}”？`, body: t ? '已经上传的部分会作废。' : '提交后这一P会从稿件里删掉。', ok: '移除', danger: true }))) return } removePart(k, p) }
  const canAdd = !view || rule?.can_add_video !== false
  return <div className={s.parts}>
    {parts.map((p, i) => {
      const t = tasks.find((x) => x.id === p.taskId), lost = !!p.taskId && !t && ready, live = t && ['waiting', 'preparing', 'uploading', 'merging'].includes(t.state)
      const old = !!p.origin, canDel = !old || (rule?.can_del_video !== false && parts.length > 1), canSwap = !old || rule?.can_replace !== false
      const menu: MenuItem[] = [
        { label: '换一个视频文件', disabled: !canSwap, onClick: () => choose(p.key) },
        ...(parts.length > 1 ? [{ label: '上移', disabled: !i, onClick: () => swap(i, i - 1) }, { label: '下移', disabled: i === parts.length - 1, onClick: () => swap(i, i + 1) }] : []),
      ]
      return <div key={p.key} className={s.part} data-bad={t?.state === 'error' || lost || !!p.origin?.reject || undefined}>
        {parts.length > 1 && <b className="num">P{i + 1}</b>}
        <div className={s.pbody}>
          {parts.length > 1 ? <input className={s.ptitle} value={p.title} aria-label={`第 ${i + 1} P 标题`} placeholder="分P标题" onChange={(e) => patch(k, (f) => ({ parts: f.parts.map((x) => (x.key === p.key ? { ...x, title: e.target.value } : x)) }))} /> : <span className={cx(s.pname, 'clamp1')} title={t?.path}>{t?.name ?? p.title}</span>}
          {(t || lost) && <div className={s.track}><i data-state={t?.state ?? 'done'} style={{ transform: `scaleX(${t ? (t.state === 'done' ? 1 : t.sent / (t.size || 1)) : 0})` }} /></div>}
          <div className={cx(s.pmeta, 'num')}><span>{t ? line(t) : lost ? '上传记录不在了，请重新选择文件' : p.origin?.reject ? '被退回：' + p.origin.reject : '已在稿件里'}</span><span>{t ? (t.state === 'uploading' || t.state === 'paused' ? `${bytes(t.sent)} / ${bytes(t.size)}` : bytes(t.size)) : p.origin ? duration(p.origin.duration) : ''}</span></div>
        </div>
        <div className={s.pacts}>
          {live && <IconButton small label="暂停" onClick={() => uploads.pause(t.id)}><Pause size={16} /></IconButton>}
          {t?.state === 'paused' && <IconButton small label="继续上传" onClick={() => uploads.resume(t.id)}><Play size={16} /></IconButton>}
          {t?.state === 'error' && <Button small icon={<RotateCw size={16} />} onClick={() => uploads.resume(t.id)}>重试</Button>}
          {t?.state === 'done' && <CircleCheck size={20} className={s.ok} aria-label="上传完成" />}
          <IconButton small label="更多" onClick={(e) => openMenu(e.currentTarget, menu)}><EllipsisVertical size={16} /></IconButton>
          {canDel && <IconButton small label="移除" onClick={() => void remove(p, t)}><X size={16} /></IconButton>}
        </div>
      </div>
    })}
    {!parts.length ? <button key="drop" type="button" className={s.drop} data-over={over || undefined} data-bad={bad ? true : undefined} onClick={() => choose()}><Upload size={30} /><strong>{over ? '松开就开始上传' : '选择视频，或拖到这里'}</strong><small>单个不超过 {maxGB}GB，可以一次选多个做成分P</small></button>
      : canAdd && <button key="add" type="button" className={s.addp} data-over={over || undefined} onClick={() => choose()}><Plus size={16} />{over ? '松开添加' : '添加分P'}</button>}
    <input ref={pick} type="file" accept={VIDEO_TYPES} multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) onFiles(f, target.current) }} />
  </div>
}
