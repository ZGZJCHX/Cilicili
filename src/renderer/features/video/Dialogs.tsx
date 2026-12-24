import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Lock, Plus } from 'lucide-react'
import { A, api } from '@/lib/api'
import { useMe } from '@/lib/me'
import { Button, Dialog, ErrorState, Skeleton, Switch, cx, toast, toastError } from '@/ui'
import { fail, patchRelation, patchStat, type Relation, type View } from './data'
import s from './video.module.css'

export function CoinDialog({ v, rel, onClose }: { v: View; rel: Relation; onClose(): void }) {
  const me = useMe(), qc = useQueryClient()
  const max = (v.copyright === 2 ? 1 : 2) - rel.coin
  const [n, set] = useState(max), [like, setLike] = useState(!rel.like), [busy, setBusy] = useState(false)
  const money = me?.money ?? 0
  const send = async () => {
    setBusy(true)
    try {
      await api.post(A + '/x/web-interface/coin/add', { aid: v.aid, multiply: n, select_like: like && !rel.like ? 1 : 0 })
      patchRelation(v.bvid, { coin: rel.coin + n, ...(like ? { like: true } : {}) })
      patchStat(v.bvid, { coin: n, ...(like && !rel.like ? { like: 1 } : {}) })
      void qc.invalidateQueries({ queryKey: ['me'] })
      onClose()
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return <Dialog open title="投币" width={400} onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" busy={busy} disabled={money < n} onClick={send}>投 {n} 枚</Button></>}>
    <div className={s.coins} role="radiogroup" aria-label="投几枚">{[1, 2].slice(0, max).map((x) => <button key={x} type="button" role="radio" aria-checked={n === x} onClick={() => set(x)}><b className="num">{x}</b>枚硬币</button>)}</div>
    <p className={s.hint}>{money < n ? `硬币不够，现在有 ${money} 枚` : `现在有 ${money} 枚`}{v.copyright === 2 ? '，转载视频最多投 1 枚' : rel.coin ? '，之前投过 1 枚' : ''}</p>
    {!rel.like && <label className={s.line}><span>同时点赞</span><Switch on={like} onChange={setLike} label="同时点赞" /></label>}
  </Dialog>
}

/** 收藏夹和关注分组共用的多选行 */
const Pick = ({ on, onClick, children, end }: { on: boolean; onClick(): void; children: React.ReactNode; end?: React.ReactNode }) => <button type="button" role="checkbox" aria-checked={on} className={s.pick} onClick={onClick}><i>{on && <Check size={14} />}</i><span className="clamp1">{children}</span><small className="num">{end}</small></button>
function NewRow({ label, secret, onCreate }: { label: string; secret?: boolean; onCreate(name: string, secret: boolean): Promise<void> }) {
  const [open, set] = useState(false), [name, setName] = useState(''), [hide, setHide] = useState(false), [busy, setBusy] = useState(false)
  if (!open) return <button type="button" className={cx(s.pick, s.add)} onClick={() => set(true)}><Plus size={16} style={{ margin: 1 }} /><span>{label}</span></button>
  const ok = async () => { if (!name.trim() || busy) return; setBusy(true); try { await onCreate(name.trim(), hide); set(false); setName('') } catch (e) { toastError(e) } finally { setBusy(false) } }
  return <div className={s.newRow}><input autoFocus aria-label="名称" placeholder="名称" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void ok(); if (e.key === 'Escape') { e.stopPropagation(); set(false) } }} />{secret && <label><Switch on={hide} onChange={setHide} label="仅自己可见" />仅自己可见</label>}<Button busy={busy} disabled={!name.trim()} onClick={ok}>新建</Button></div>
}
const Loading = () => <>{[60, 40, 52, 34].map((w) => <div key={w} className={s.pick}><Skeleton w={18} h={18} style={{ borderRadius: 'var(--r-xs)' }} /><Skeleton w={w + '%'} /></div>)}</>

interface Folder { id: number; title: string; attr: number; fav_state: 0 | 1; media_count: number }
export function FavDialog({ v, onClose }: { v: View; onClose(): void }) {
  const me = useMe(), qc = useQueryClient()
  const key = ['fav-pick', v.aid]
  const q = useQuery({ queryKey: key, enabled: !!me?.mid, staleTime: 0, gcTime: 0, queryFn: () => api.get<{ list: Folder[] | null }>(A + '/x/v3/fav/folder/created/list-all', { type: 2, rid: v.aid, up_mid: me!.mid }).then((d) => d?.list ?? []) })
  const [sel, set] = useState<Set<number> | null>(null), [busy, setBusy] = useState(false)
  useEffect(() => { if (q.data && !sel) set(new Set(q.data.filter((f) => f.fav_state).map((f) => f.id))) }, [q.data])
  const flip = (id: number) => set((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n })
  const had = q.data?.filter((f) => f.fav_state).map((f) => f.id) ?? []
  const add = [...(sel ?? [])].filter((i) => !had.includes(i)), del = had.filter((i) => !sel?.has(i))
  const save = async () => {
    setBusy(true)
    try {
      await api.post(A + '/x/v3/fav/resource/deal', { rid: v.aid, type: 2, add_media_ids: add.join(','), del_media_ids: del.join(','), platform: 'web' })
      const on = !!sel!.size
      patchRelation(v.bvid, { favorite: on })
      if (on !== !!had.length) patchStat(v.bvid, { favorite: on ? 1 : -1 })
      void qc.invalidateQueries({ queryKey: ['library'] })
      if (on && had.length) toast('收藏夹已更新')
      onClose()
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return <Dialog open title="收藏到" width={420} onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" busy={busy} disabled={!add.length && !del.length} onClick={save}>保存</Button></>}>
    <div className={s.picks}>{q.error ? <ErrorState small error={q.error} onRetry={q.refetch} /> : !q.data || !sel ? <Loading /> : <>
      {q.data.map((f) => <Pick key={f.id} on={sel.has(f.id)} onClick={() => flip(f.id)} end={<>{!!(f.attr & 1) && <Lock size={12} aria-label="仅自己可见" />}{f.media_count}</>}>{f.title}</Pick>)}
      <NewRow label="新建收藏夹" secret onCreate={async (title, hide) => { const d = await api.post<{ id: number }>(A + '/x/v3/fav/folder/add', { title, privacy: hide ? 1 : 0 }); await q.refetch(); if (d?.id) set((o) => new Set(o).add(d.id)) }} /></>}</div>
  </Dialog>
}

export function GroupDialog({ mid, name, onClose }: { mid: number; name: string; onClose(): void }) {
  const q = useQuery({ queryKey: ['follow-groups', mid], staleTime: 0, gcTime: 0, queryFn: async () => {
    const [tags, cur] = await Promise.all([api.get<{ tagid: number; name: string; count: number }[]>(A + '/x/relation/tags'), api.get<{ tag: number[] | null; special: number }>(A + '/x/relation', { fid: mid })])
    return { tags: tags.filter((t) => t.tagid !== 0), cur: [...new Set([...(cur.tag ?? []).filter((t) => t !== 0), ...(cur.special ? [-10] : [])])] }
  } })
  const [sel, set] = useState<Set<number> | null>(null), [busy, setBusy] = useState(false)
  useEffect(() => { if (q.data && !sel) set(new Set(q.data.cur)) }, [q.data])
  const flip = (id: number) => set((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n })
  const save = async () => { setBusy(true); try { await api.post(A + '/x/relation/tags/addUsers', { fids: mid, tagids: sel!.size ? [...sel!].join(',') : 0 }); toast('分组已更新'); onClose() } catch (e) { toastError(e) } finally { setBusy(false) } }
  return <Dialog open title={<>给 {name} 分组</>} width={400} onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" busy={busy} disabled={!sel} onClick={save}>保存</Button></>}>
    <div className={s.picks}>{q.error ? <ErrorState small error={q.error} onRetry={q.refetch} /> : !q.data || !sel ? <Loading /> : <>
      {q.data.tags.map((t) => <Pick key={t.tagid} on={sel.has(t.tagid)} onClick={() => flip(t.tagid)} end={t.count}>{t.name}</Pick>)}
      <NewRow label="新建分组" onCreate={async (tag) => { const d = await api.post<{ tagid: number }>(A + '/x/relation/tag/create', { tag }); await q.refetch(); if (d?.tagid) set((o) => new Set(o).add(d.tagid)) }} /></>}</div>
  </Dialog>
}
