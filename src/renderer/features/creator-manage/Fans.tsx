import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Ban, Ellipsis, Mail, UserRound, UserX } from 'lucide-react'
import { Avatar, Button, Empty, ErrorState, IconButton, LoadMore, Page, Skeleton, Tabs, confirm, cx, openMenu, toast, toastError, type MenuItem } from '@/ui'
import { ago, count } from '@/lib/format'
import { nav } from '@/lib/nav'
import { useMe } from '@/lib/me'
import { A, api, mget, queryClient, usePaged, useRefreshOnShow } from './data'
import { Keep } from './parts'
import s from './manage.module.css'

type View = 'fans' | 'mutual' | 'black' | 'rank'
type ListView = Exclude<View, 'rank'>
const PS = 40
/** act：1 关注 2 取关 5 拉黑 6 取消拉黑 7 移除粉丝 */
const modify = (fid: number, act: number) => api.post(A + '/x/relation/modify', { fid, act, re_src: 11 })

export function FansTab() {
  const mid = useMe()?.mid
  const [view, setView] = useState<View>('fans')
  useRefreshOnShow('rel')
  const stat = useQuery({ queryKey: ['cm', 'rel', 'stat', mid], enabled: !!mid, queryFn: () => api.get(A + '/x/relation/stat', { vmid: mid }) }).data
  const friends = useQuery({ queryKey: ['cm', 'rel', 'friends', mid], enabled: !!mid, queryFn: () => api.get(A + '/x/relation/friends', { vmid: mid }) }).data
  if (!mid) return <Page><Skeleton h={200} style={{ borderRadius: 'var(--r-in)' }} /></Page>
  const mutual = friends && (friends.list?.length ?? 0)
  return <Page onRefresh={() => void queryClient.invalidateQueries({ queryKey: ['cm', 'rel'] })}><div className={s.root}>
    <div className={s.bar}><Tabs<View> value={view} onChange={setView} options={[{ value: 'fans', label: '粉丝', count: stat?.follower }, { value: 'mutual', label: '互相关注', count: mutual }, { value: 'black', label: '黑名单', count: stat?.black }, { value: 'rank', label: '粉丝排行' }]} /></div>
    <Keep value={view} render={(v) => (v === 'rank' ? <Rank mid={mid} /> : <People mid={mid} view={v} />)} />
  </div></Page>
}

function People({ mid, view }: { mid: number; view: ListView }) {
  const black = view === 'black'
  const key = ['cm', 'rel', view, mid]
  const q = usePaged<any>(key, async (pn) => {
    // 互关一次全返回
    if (view === 'mutual') return { items: (await api.get(A + '/x/relation/friends', { vmid: mid }))?.list ?? [], more: false }
    const d = await api.get(A + (black ? '/x/relation/blacks' : '/x/relation/followers'), black ? { pn, ps: PS, re_version: 0 } : { vmid: mid, pn, ps: PS, order: 'desc' })
    const items = d?.list ?? []
    return { items, more: !!items.length && pn * PS < (d?.total ?? 0) }
  })
  // 本地改过的关系值和已移走的人，避免整页重取打断浏览
  const [attr, setAttr] = useState<Record<number, number>>({})
  const [gone, setGone] = useState<number[]>([])
  // 关系变了，数量和另外几个列表下次显示时重取
  const changed = () => void queryClient.invalidateQueries({ predicate: ({ queryKey: k }) => k[0] === 'cm' && k[1] === 'rel' && k[2] !== view && k[2] !== 'rank' })

  const follow = async (u: any, now: number) => {
    const on = now === 2 || now === 6
    setAttr((a) => ({ ...a, [u.mid]: on ? 0 : 6 }))
    try { await modify(u.mid, on ? 2 : 1); toast(on ? '已取消关注' : '已关注'); changed() } catch (e) { setAttr((a) => ({ ...a, [u.mid]: now })); toastError(e) }
  }
  const drop = async (u: any, act: number, done: string) => {
    setGone((g) => [...g, u.mid])
    try { await modify(u.mid, act); toast(done); changed() } catch (e) { setGone((g) => g.filter((x) => x !== u.mid)); toastError(e) }
  }
  const remove = async (u: any) => { if (await confirm({ title: `移除粉丝 ${u.uname}？`, body: '对方会取消对你的关注。', ok: '移除', danger: true })) void drop(u, 7, '已移除粉丝') }
  const block = async (u: any) => { if (await confirm({ title: `拉黑 ${u.uname}？`, body: '对方不能再关注你、评论你或给你发私信。', ok: '拉黑', danger: true })) void drop(u, 5, '已拉黑') }

  const items = q.items.filter((u) => !gone.includes(u.mid))
  if (q.error && !q.items.length) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  if (!q.isPending && !items.length && !q.hasNextPage) return <Empty title={black ? '黑名单是空的' : view === 'mutual' ? '还没有互相关注的人' : '还没有粉丝'}><p>{black ? '在粉丝列表或评论里拉黑的人会出现在这里。' : view === 'mutual' ? '回关粉丝后，对方会出现在这里。' : '发布视频或动态后，新粉丝会出现在这里。'}</p></Empty>
  return <>
    <div className={s.people}>
      {items.map((u) => {
        const now = attr[u.mid] ?? u.attribute, mutual = now === 6, following = mutual || now === 2
        const menu = (): MenuItem[] => [
          { label: '查看空间', icon: <UserRound size={16} />, onClick: () => nav.go('space', { mid: u.mid }) },
          ...(black ? [] : [{ label: '发私信', icon: <Mail size={16} />, onClick: () => nav.go('messages', { tab: 'chat', talker: u.mid }) },
            { sep: true, label: '' },
            { label: '移除粉丝', icon: <UserX size={16} />, danger: true, onClick: () => void remove(u) },
            { label: '拉黑', icon: <Ban size={16} />, danger: true, onClick: () => void block(u) }]),
        ]
        return <div key={u.mid} className={s.person} onContextMenu={(e) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, menu()) }}>
          <Avatar src={u.face} size={48} mid={u.mid} name={u.uname} />
          <button type="button" className={s.itemText} onClick={() => nav.go('space', { mid: u.mid })}>
            <b className="clamp1">{u.uname}</b>
            {/* 固定两行：有没有签名，名字和头像都在同一条线上 */}
            <span className="clamp1">{view !== 'mutual' && !!u.mtime && <>{ago(u.mtime)} {black ? '拉黑' : mutual ? '互相关注' : '关注了你'}　</>}{(u.official_verify?.desc || u.sign?.trim() || '').replace(/\n/g, ' ')}</span>
          </button>
          {black ? <Button small onClick={() => void drop(u, 6, `已解除对 ${u.uname} 的拉黑`)}>解除拉黑</Button> : <>
            <Button small kind={following ? 'ghost' : 'default'} onClick={() => void follow(u, now)}>{following ? '已关注' : '回关'}</Button>
            <IconButton small label="发私信" onClick={() => nav.go('messages', { tab: 'chat', talker: u.mid })}><Mail size={16} /></IconButton>
          </>}
          <IconButton small label="更多" onClick={(e) => openMenu(e.currentTarget, menu())}><Ellipsis size={16} /></IconButton>
        </div>
      })}
      {q.isPending && Array.from({ length: 12 }, (_, i) => <Skeleton key={i} h={72} style={{ borderRadius: 'var(--r-in)' }} />)}
    </div>
    {!q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} endText={view === 'fans' && q.total && q.items.length < q.total ? `接口只给到最近的 ${q.items.length} 位` : '到底了'} />}
  </>
}

function Rank({ mid }: { mid: number }) {
  const q = useQuery({ queryKey: ['cm', 'rel', 'rank', mid], queryFn: () => mget('/x/web/data/fan', { mid }) })
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  const lists = [['video_play', '视频播放排行'], ['video_act', '视频互动排行'], ['dynamic_act', '动态互动排行']] as const
  const any = lists.some(([k]) => q.data?.rank_list?.[k]?.length)
  if (!q.isPending && !any) return <Empty title="还没有粉丝排行"><p>粉丝看过你的视频或动态后，这里会按活跃程度排序。</p></Empty>
  return <div className={s.ranks}>
    {lists.map(([k, title]) => <section key={k}>
      <h2>{title}</h2>
      {q.isPending ? Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={44} style={{ marginBottom: 8, borderRadius: 'var(--r-in)' }} />) : !q.data?.rank_list?.[k]?.length ? <p className={s.note}>暂时没有数据</p> : <ol>
        {q.data.rank_list[k].map((u: any, i: number) => <li key={u.mid}>
          <span className={cx(s.no, 'num')} data-top={i < 3 || undefined}>{i + 1}</span>
          <button type="button" onClick={() => nav.go('space', { mid: u.mid })}><Avatar src={u.photo} size={36} /><span className="clamp1">{u.uname}</span></button>
          <IconButton small label="发私信" onClick={() => nav.go('messages', { tab: 'chat', talker: u.mid })}><Mail size={16} /></IconButton>
        </li>)}
      </ol>}
    </section>)}
  </div>
}
