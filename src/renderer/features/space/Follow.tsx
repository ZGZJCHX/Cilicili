/** 关注按钮：关注、取关、分组、特别关注、拉黑 */
import { useState } from 'react'
import { create } from 'zustand'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronDown, Plus, Star, Tags, UserMinus } from 'lucide-react'
import { Button, Dialog, Skeleton, confirm, openMenu, toast, toastError, type MenuItem } from '@/ui'
import { queryClient } from '@/lib/query'
import { A, api } from './data'
import s from './space.module.css'

/** 0 未关注 1 悄悄关注 2 已关注 6 互关 128 已拉黑。本次会话里改过的以这里为准 */
export const useRel = create<{ attr: Record<number, number>; special: Record<number, boolean> }>(() => ({ attr: {}, special: {} }))
const setAttr = (mid: number, v: number) => useRel.setState((x) => ({ attr: { ...x.attr, [mid]: v } }))
const current = (mid: number, fallback: number) => useRel.getState().attr[mid] ?? fallback

const modify = (fid: number, act: number) => api.post(A + '/x/relation/modify', { fid, act, re_src: 11 })
const refresh = () => { void queryClient.invalidateQueries({ queryKey: ['space', 'rel-tags'] }) }

async function change(mid: number, before: number, act: number, after: number, done?: () => void) {
  setAttr(mid, after)
  try { await modify(mid, act); done?.(); refresh() } catch (e: any) {
    if (e?.code === 22014) return
    setAttr(mid, before); toastError(e)
  }
}
export const follow = (mid: number, before: number, followsMe = false) => change(mid, before, 1, followsMe ? 6 : 2, () => toast('已关注'))
export const unfollow = (mid: number, before: number) => change(mid, before, before === 1 ? 4 : 2, 0, () => toast('已取消关注', { action: { label: '撤销', onClick: () => void change(mid, 0, before === 1 ? 3 : 1, before) } }))
export async function block(mid: number, name: string, before: number) {
  if (await confirm({ title: `拉黑 ${name}？`, body: '拉黑后会取消互相关注，对方不能再关注你、给你发私信和评论。', ok: '拉黑', danger: true })) void change(mid, before, 5, 128, () => toast('已拉黑'))
}
export const unblock = (mid: number) => change(mid, 128, 6, 0, () => toast('已解除拉黑'))

export function FollowButton({ mid, attr: fetched, special: sp, followsMe, small }: { mid: number; attr: number; special?: boolean; followsMe?: boolean; small?: boolean }) {
  const attr = useRel((x) => x.attr[mid]) ?? fetched
  const special = useRel((x) => x.special[mid]) ?? !!sp
  const [groups, setGroups] = useState(false)
  if (attr === 128) return <Button small={small} onClick={() => void unblock(mid)}>解除拉黑</Button>
  if (!attr) return <Button small={small} kind={small ? 'default' : 'primary'} icon={<Plus size={15} />} onClick={() => void follow(mid, attr, followsMe)}>{followsMe ? '回关' : '关注'}</Button>
  const toggleSpecial = async () => {
    useRel.setState((x) => ({ special: { ...x.special, [mid]: !special } }))
    try { await api.post(A + `/x/relation/tag/special/${special ? 'del' : 'add'}`, { fid: mid }); toast(special ? '已移出特别关注' : '已设为特别关注'); refresh() }
    catch (e) { useRel.setState((x) => ({ special: { ...x.special, [mid]: special } })); toastError(e) }
  }
  const items: MenuItem[] = [
    ...(attr === 1 ? [] : [{ label: special ? '取消特别关注' : '设为特别关注', icon: <Star size={16} />, onClick: () => void toggleSpecial() }, { label: '设置分组', icon: <Tags size={16} />, onClick: () => setGroups(true) }, { sep: true, label: '' }]),
    { label: '取消关注', icon: <UserMinus size={16} />, onClick: () => void unfollow(mid, current(mid, fetched)) },
  ]
  return <>
    <Button small={small} onClick={(e) => { e.stopPropagation(); openMenu(e.currentTarget, items) }}>{attr === 1 ? '悄悄关注中' : special ? '特别关注' : attr === 6 ? '已互粉' : '已关注'}<ChevronDown size={14} /></Button>
    {groups && <GroupDialog mid={mid} onClose={() => setGroups(false)} />}
  </>
}


function GroupDialog({ mid, onClose }: { mid: number; onClose(): void }) {
  const q = useQuery({
    queryKey: ['space', 'rel-groups-of', mid], staleTime: 0, gcTime: 0,
    queryFn: async () => {
      const [tags, rel] = await Promise.all([api.get<any[]>(A + '/x/relation/tags'), api.get(A + '/x/relation', { fid: mid })])
      return { tags: tags.filter((t) => t.tagid > 0), own: (rel?.tag ?? []).filter((t: number) => t > 0) as number[] }
    },
  })
  const [picked, setPicked] = useState<number[] | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const sel = picked ?? q.data?.own ?? []
  const create = async () => {
    const tag = name.trim()
    if (!tag) return
    try { const d = await api.post(A + '/x/relation/tag/create', { tag }); setName(''); setPicked([...sel, d.tagid]); await q.refetch(); refresh() } catch (e) { toastError(e) }
  }
  const save = async () => {
    setBusy(true)
    try { await api.post(A + '/x/relation/tags/addUsers', { fids: mid, tagids: sel.join(',') || '0' }); toast('分组已保存'); refresh(); onClose() }
    catch (e) { toastError(e) } finally { setBusy(false) }
  }
  return <Dialog open title="设置分组" width={380} onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" busy={busy} disabled={!q.data} onClick={() => void save()}>保存</Button></>}>
    <div className={s.groups} onClick={(e) => e.stopPropagation()}>
      {q.isPending && [0, 1, 2].map((i) => <Skeleton key={i} h={36} style={{ borderRadius: 'var(--r-in)' }} />)}
      {q.error && <p>{(q.error as Error).message}</p>}
      {q.data?.tags.map((t) => { const on = sel.includes(t.tagid); return <button key={t.tagid} type="button" role="checkbox" aria-checked={on} onClick={() => setPicked(on ? sel.filter((x) => x !== t.tagid) : [...sel, t.tagid])}><i>{on && <Check size={13} />}</i>{t.name}<small className="num">{t.count}</small></button> })}
      {q.data && <div className={s.newGroup}><input value={name} placeholder="新分组名称" maxLength={16} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void create() }} /><Button small onClick={() => void create()}>新建</Button></div>}
    </div>
  </Dialog>
}
