/** 收藏夹数据、挑选弹窗和新建/编辑弹窗（稍后再看也用）。 */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Folder as FolderIcon, Lock, Plus } from 'lucide-react'
import { A, api } from '@/lib/api'
import { useMe } from '@/lib/me'
import { queryClient } from '@/lib/query'
import { Button, Dialog, ErrorState, Skeleton, Switch, toast, toastError } from '@/ui'
import s from './library.module.css'

export interface Folder { id: number; mid: number; attr: number; title: string; cover?: string; intro?: string; media_count: number; type?: number; upper?: { mid: number; name: string } }
export const isPrivate = (f: Folder) => (f.attr & 1) === 1
export const isDefault = (f: Folder) => (f.attr & 2) === 0
export const FOLDERS = ['library', 'folders']

export function useFolders() {
  const mid = useMe()?.mid
  return useQuery({
    queryKey: [...FOLDERS, mid], enabled: !!mid,
    queryFn: async () => {
      const all: Folder[] = []
      for (let pn = 1; pn <= 10; pn++) {
        const d = await api.get(A + '/x/v3/fav/folder/created/list', { up_mid: mid, pn, ps: 40, platform: 'web' })
        all.push(...(d?.list ?? []))
        if (!d?.has_more) break
      }
      return all
    },
  })
}
export const refreshFolders = () => queryClient.invalidateQueries({ queryKey: FOLDERS })

/** folder 为 null 是新建；undefined 是关闭 */
export function FolderForm({ folder, onClose, onCreated }: { folder: Folder | null | undefined; onClose(): void; onCreated?(f: Folder): void }) {
  const [title, setTitle] = useState(''), [intro, setIntro] = useState(''), [priv, setPriv] = useState(false), [busy, setBusy] = useState(false)
  const open = folder !== undefined
  useEffect(() => { if (open) { setTitle(folder?.title ?? ''); setIntro(folder?.intro ?? ''); setPriv(folder ? isPrivate(folder) : false) } }, [open, folder?.id])
  const save = async () => {
    if (!title.trim() || busy) return
    setBusy(true)
    try {
      const form = { title: title.trim(), intro, privacy: priv ? 1 : 0 }
      const d = await api.post(A + (folder ? '/x/v3/fav/folder/edit' : '/x/v3/fav/folder/add'), folder ? { media_id: folder.id, ...form } : form)
      await refreshFolders()
      toast(folder ? '已保存' : '已新建收藏夹'); onClose()
      if (!folder && d) onCreated?.(d)
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }
  return <Dialog open={open} title={folder ? '编辑收藏夹' : '新建收藏夹'} width={440} onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" busy={busy} disabled={!title.trim()} onClick={save}>保存</Button></>}>
    <form className={s.form} onSubmit={(e) => { e.preventDefault(); void save() }}>
      <label>名称<input autoFocus value={title} maxLength={20} onChange={(e) => setTitle(e.target.value)} disabled={!!folder && isDefault(folder)} /></label>
      <label>简介<textarea value={intro} maxLength={200} rows={3} onChange={(e) => setIntro(e.target.value)} /></label>
      <div>仅自己可见<Switch label="仅自己可见" on={priv} onChange={setPriv} /></div>
      <button hidden />
    </form>
  </Dialog>
}

/** 复制/移动时挑目标收藏夹 */
export function FolderPicker({ title, exclude, onPick, onClose }: { title: string | null; exclude?: number; onPick(f: Folder): void; onClose(): void }) {
  const q = useFolders()
  const [creating, setCreating] = useState(false)
  return <>
    <Dialog open={!!title && !creating} title={title} width={420} onClose={onClose} footer={<Button kind="ghost" icon={<Plus size={16} />} onClick={() => setCreating(true)}>新建收藏夹</Button>}>
      {q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <div className={s.picker}>
        {q.isPending && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={40} style={{ borderRadius: 'var(--r-in)' }} />)}
        {q.data?.filter((f) => f.id !== exclude).map((f) => <button key={f.id} type="button" onClick={() => onPick(f)}><FolderIcon size={18} /><span className="clamp1">{f.title}</span>{isPrivate(f) && <Lock size={14} aria-label="仅自己可见" />}<small className="num">{f.media_count}</small></button>)}
      </div>}
    </Dialog>
    <FolderForm folder={creating ? null : undefined} onClose={() => setCreating(false)} />
  </>
}
