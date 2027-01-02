import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Ban, Ellipsis, Mail, Pencil, Trash2, UserX } from 'lucide-react'
import { Avatar, Button, Dialog, Empty, ErrorState, Grow, IconButton, LoadMore, SearchInput, Segmented, Skeleton, confirm, cx, openMenu, toast, toastError, type MenuItem } from '@/ui'
import { nav } from '@/lib/nav'
import { queryClient } from '@/lib/query'
import { A, api, usePaged } from './data'
import { FollowButton, block, unblock, useRel } from './Follow'
import s from './space.module.css'

const SPECIAL = -10, WHISPER = -1, BLACK = -2

/** 列表自带的关系值不可靠（分组成员、别人的关注列表），批量查一次自己和他们的关系 */
async function withRelation(list: any[]) {
  if (!list.length) return list
  const d = await api.get(A + '/x/relation/relations', { fids: list.map((u) => u.mid).join(',') })
  return list.map((u) => ({ ...u, attribute: d?.[u.mid]?.attribute ?? 0, special: d?.[u.mid]?.special ?? 0 }))
}

export function People({ mid, self, me, kind }: { mid: number; self: boolean; me: number; kind: 'followings' | 'followers' }) {
  const [group, setGroup] = useState<number | null>(null)
  const [order, setOrder] = useState('')
  const [name, setName] = useState('')
  const [removed, setRemoved] = useState<number[]>([])
  const [renaming, setRenaming] = useState<any>(null)
  const followings = kind === 'followings'
  const tags = useQuery({ queryKey: ['space', 'rel-tags'], enabled: self && followings, queryFn: () => api.get<any[]>(A + '/x/relation/tags') }).data ?? []
  const PS = 40
  const q = usePaged(['space', 'people', mid, kind, group, order, name], async (pn) => {
    let items: any[] = [], total: number | undefined, more = false
    if (!followings) {
      const d = await api.get(A + '/x/relation/fans', { vmid: mid, pn, ps: PS, order: 'desc' })
      items = d?.list ?? []; total = d?.total; more = pn * PS < (total ?? 0) && !!items.length
    } else if (name) {
      const d = await api.get(A + '/x/relation/followings/search', { vmid: mid, name, pn, ps: PS, order: 'desc', order_type: 'attention' }, { wbi: true })
      items = d?.list ?? []; total = d?.total; more = pn * PS < (total ?? 0) && !!items.length
    } else if (group === WHISPER || group === BLACK) {
      const d = await api.get(A + (group === WHISPER ? '/x/relation/whispers' : '/x/relation/blacks'), { pn, ps: PS, re_version: 0 })
      items = (d?.list ?? []).map((u: any) => ({ ...u, attribute: group === WHISPER ? 1 : 128 })); total = d?.total; more = items.length === PS
    } else if (group !== null) {
      items = await withRelation((await api.get<any[]>(A + '/x/relation/tag', { mid, tagid: group, pn, ps: PS })) ?? []); more = items.length === PS
    } else {
      const d = await api.get(A + '/x/relation/followings', { vmid: mid, pn, ps: PS, order: 'desc', order_type: order })
      items = d?.list ?? []; total = d?.total; more = pn * PS < (total ?? 0) && !!items.length
    }
    if (!self) items = await withRelation(items)
    return { items, more, total }
  })
  const code = (q.error as any)?.code
  const items = q.items.filter((u) => !removed.includes(u.mid))
  const capped = !self && !q.hasNextPage && !!q.total && q.items.length < q.total
  const groupTag = group !== null && group > 0 ? tags.find((t) => t.tagid === group) : undefined

  const removeFan = async (u: any) => {
    if (!(await confirm({ title: `移除粉丝 ${u.uname}？`, body: '对方会取消对你的关注。', ok: '移除', danger: true }))) return
    setRemoved((r) => [...r, u.mid])
    try { await api.post(A + '/x/relation/modify', { fid: u.mid, act: 7, re_src: 11 }); toast('已移除粉丝') } catch (e) { setRemoved((r) => r.filter((x) => x !== u.mid)); toastError(e) }
  }
  const deleteGroup = async () => {
    if (!groupTag || !(await confirm({ title: `删除分组“${groupTag.name}”？`, body: '分组里的人仍然保持关注。', ok: '删除', danger: true }))) return
    try { await api.post(A + '/x/relation/tag/del', { tagid: groupTag.tagid }); setGroup(null); void queryClient.invalidateQueries({ queryKey: ['space', 'rel-tags'] }) } catch (e) { toastError(e) }
  }

  if (code === 22115) return <Empty title="对方没有公开关注列表" />
  if (code === 22118) return <Empty title="对方没有公开粉丝列表" />
  const groups = [{ tagid: null as number | null, name: '全部关注', count: undefined as number | undefined }, ...tags.filter((t) => t.tagid === SPECIAL), ...tags.filter((t) => t.tagid !== SPECIAL), { tagid: WHISPER, name: '悄悄关注', count: undefined }, { tagid: BLACK, name: '黑名单', count: undefined }]

  return <>
    <div className={s.toolbar}>
      {followings && group === null && !name && <Segmented<string> value={order} options={[{ value: '', label: '最近关注' }, { value: 'attention', label: '最常访问' }]} onChange={setOrder} />}
      {followings && self && <SearchInput className={s.search} live placeholder="搜索我的关注" onSearch={(v) => { setName(v); setGroup(null) }} />}
      <Grow />
      {groupTag && <><Button icon={<Pencil size={16} />} onClick={() => setRenaming(groupTag)}>改名</Button><Button icon={<Trash2 size={16} />} onClick={() => void deleteGroup()}>删除分组</Button></>}
    </div>
    {self && followings && <div data-picks="" className={s.chips}>
      {groups.map((t) => <button key={String(t.tagid)} type="button" aria-pressed={group === t.tagid && !name} onClick={() => { setGroup(t.tagid); setName('') }}>{t.name}{t.count !== undefined && <small className="num">{t.count}</small>}</button>)}
    </div>}
    {q.error && !items.length ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : <>
      <div className={s.people}>
        {items.map((u) => <Person key={u.mid} u={u} me={me} fansOfMine={self && !followings} black={group === BLACK} onRemoveFan={() => void removeFan(u)} />)}
        {q.isPending && Array.from({ length: 12 }, (_, i) => <Skeleton key={i} h={76} style={{ borderRadius: 'var(--r-in)' }} />)}
      </div>
      {!q.isPending && !items.length && !q.hasNextPage ? <Empty title={name ? `没有找到“${name}”` : !followings ? '还没有粉丝' : group !== null ? '这个分组里还没有人' : '还没有关注任何人'} />
        : !q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} endText={capped ? 'B 站只允许查看前面这些' : '到底了'} />}
    </>}
    {renaming && <Rename tag={renaming} onClose={() => setRenaming(null)} />}
  </>
}

function Person({ u, me, fansOfMine, black, onRemoveFan }: { u: any; me: number; fansOfMine: boolean; black: boolean; onRemoveFan(): void }) {
  const attr = useRel((x) => x.attr[u.mid]) ?? u.attribute
  const open = () => nav.go('space', { mid: u.mid })
  const more = (): MenuItem[] => [
    { label: '发私信', icon: <Mail size={16} />, onClick: () => nav.go('messages', { tab: 'chat', talker: u.mid }) },
    ...(fansOfMine ? [{ label: '移除粉丝', icon: <UserX size={16} />, onClick: onRemoveFan }] : []),
    attr === 128 ? { label: '解除拉黑', icon: <Ban size={16} />, onClick: () => void unblock(u.mid) } : { label: '拉黑', icon: <Ban size={16} />, danger: true, onClick: () => void block(u.mid, u.uname, attr) },
  ]
  return <div className={s.person}>
    <button type="button" aria-label={u.uname + ' 的空间'} onClick={open}><Avatar src={u.face} size={48} /></button>
    <button type="button" className={s.personText} onClick={open} onContextMenu={(e) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, more()) }}>
      <b className="clamp1">{u.uname}</b>
      <span className="clamp1" title={u.official_verify?.desc || u.sign}>{u.official_verify?.desc || u.sign?.replace(/\n/g, ' ') || '没有签名'}</span>
    </button>
    {u.mid !== me && <>
      {black && attr !== 128 ? <span className={s.muted}>已解除</span> : <FollowButton small mid={u.mid} attr={u.attribute} special={u.special === 1} followsMe={fansOfMine} />}
      <IconButton small label="更多" onClick={(e) => openMenu(e.currentTarget, more())}><Ellipsis size={16} /></IconButton>
    </>}
  </div>
}

function Rename({ tag, onClose }: { tag: any; onClose(): void }) {
  const [name, setName] = useState<string>(tag.name)
  const save = async () => {
    if (!name.trim()) return
    try { await api.post(A + '/x/relation/tag/update', { tagid: tag.tagid, name: name.trim() }); void queryClient.invalidateQueries({ queryKey: ['space', 'rel-tags'] }); onClose() } catch (e) { toastError(e) }
  }
  return <Dialog open title="分组改名" width={360} onClose={onClose} footer={<><Button onClick={onClose}>取消</Button><Button kind="primary" onClick={() => void save()}>保存</Button></>}>
    <div className={s.newGroup}><input autoFocus value={name} maxLength={16} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void save() }} /></div>
  </Dialog>
}
