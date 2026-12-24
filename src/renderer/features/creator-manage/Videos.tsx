import { useRef, useState, type ReactNode } from 'react'
import { ChartColumn, Copy, Ellipsis, ExternalLink, MessageSquare, PencilLine, Play, Trash2, Upload } from 'lucide-react'
import { Button, Empty, ErrorState, IconButton, Img, LoadMore, SearchInput, Select, Skeleton, confirm, cx, hang, openMenu, type MenuItem } from '@/ui'
import { count, dateTime, duration } from '@/lib/format'
import { nav } from '@/lib/nav'
import { copy, mget, usePaged, useRefreshOnShow, webPage } from './data'
import { Filter } from './parts'
import s from './manage.module.css'

type Status = 'all' | 'is_pubing' | 'pubed' | 'not_pubed'
type Order = 'senddate' | 'click' | 'dm_count' | 'scores' | 'stow'
const PS = 20
/** 表格里写全数，和概览、数据页对得上；十万以上才缩写 */
const whole = (n = 0) => (n < 1e5 ? n.toLocaleString('zh-CN') : count(n))
const COLS = [['view', '播放'], ['like', '点赞'], ['danmaku', '弹幕'], ['reply', '评论'], ['coin', '硬币'], ['favorite', '收藏'], ['share', '分享']] as const

export function Videos({ tabs }: { tabs: ReactNode }) {
  const [status, setStatus] = useState<Status>('all')
  const [order, setOrder] = useState<Order>('senddate')
  const [keyword, setKeyword] = useState('')
  useRefreshOnShow('videos')
  const q = usePaged<any>(['cm', 'videos', status, order, keyword], async (pn) => {
    const d = await mget('/x/web/archives', { status: status === 'all' ? 'is_pubing,pubed,not_pubed' : status, pn, ps: PS, keyword: keyword || undefined, order, coop: 1, interactive: 1 })
    const items = d?.arc_audits ?? []
    return { items, more: items.length > 0 && pn * PS < (d?.page?.count ?? 0), total: d?.page?.count, extra: d?.class }
  })
  // 换筛选时沿用上一次的数量，免得数字闪一下、控件跟着跳
  const counts = useRef<{ pubed: number; not_pubed: number; is_pubing: number }>(undefined)
  if (q.extra) counts.current = q.extra
  const c = counts.current

  return <>
    <div className={s.bar}>
      {tabs}
      <Filter<Status> value={status} onChange={setStatus} options={[['all', '全部', c && c.pubed + c.not_pubed + c.is_pubing], ['is_pubing', '进行中', c?.is_pubing], ['pubed', '已发布', c?.pubed], ['not_pubed', '被退回', c?.not_pubed]]} />
      <div className={s.end}>
        <SearchInput live className={s.search} placeholder="搜索稿件标题" defaultValue={keyword} onSearch={setKeyword} />
        <Select<Order> label="排序" value={order} onChange={setOrder} options={[{ value: 'senddate', label: '投稿时间' }, { value: 'click', label: '播放最多' }, { value: 'dm_count', label: '弹幕最多' }, { value: 'scores', label: '评论最多' }, { value: 'stow', label: '收藏最多' }]} />
      </div>
    </div>
    {q.error && !q.items.length ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !q.isPending && !q.items.length ? (
      <Empty title={keyword ? `没有找到“${keyword}”` : status === 'is_pubing' ? '没有审核或处理中的稿件' : status === 'not_pubed' ? '没有被退回的稿件' : '还没有投稿视频'}>
        {!!keyword && <p>换个词，或清空搜索看全部稿件。</p>}
        {!keyword && status !== 'not_pubed' && <Button kind="primary" icon={<Upload size={16} />} onClick={() => nav.go('creator', { tab: 'upload' })}>投稿</Button>}
      </Empty>
    ) : <>
      <div className={s.table}>
        <div className={cx(s.tr, s.th)}><span>稿件</span>{COLS.map(([k, t]) => <span key={k} className={s.cell}>{t}</span>)}<span className={s.ops}>操作</span></div>
        {q.items.map((v) => <Row key={v.Archive.aid} v={v} />)}
        {q.isPending && Array.from({ length: 6 }, (_, i) => <div key={i} className={s.skrow}><Skeleton w={176} h={99} style={{ borderRadius: 'var(--r-md)' }} /><div style={{ flex: 1 }}><Skeleton w="42%" h={16} /><Skeleton w="22%" style={{ marginTop: 12 }} /></div></div>)}
      </div>
      {!q.isPending && <LoadMore more={q.hasNextPage} busy={q.isFetchingNextPage} error={q.isFetchNextPageError ? q.error : undefined} onLoad={() => void q.fetchNextPage()} endText={q.total ? `共 ${q.total} 个稿件` : '到底了'} />}
    </>}
  </>
}

/** 状态 + 下一步：要不要动手，一句话说清 */
function status(a: any): { text: string; tone: 'ok' | 'wait' | 'bad'; next?: string } {
  if (a.state >= 0) return a.is_only_self ? { text: '仅自己可见', tone: 'wait', next: '别人看不到，要公开请在编辑里改' } : { text: '已发布', tone: 'ok' }
  if (a.reject_reason) return { text: '被退回', tone: 'bad', next: '按原因改好后重新提交' }
  if (a.dtime * 1000 > Date.now()) return { text: `定时 ${dateTime(a.dtime)} 发布`, tone: 'wait', next: '到时间自动公开' }
  const d: string = a.state_desc || ''
  if (/转码/.test(d)) return { text: '转码中', tone: 'wait', next: '转完自动进入审核' }
  if (/审/.test(d)) return { text: '审核中', tone: 'wait', next: '通过后自动公开，不用操作' }
  return { text: d || '处理中', tone: 'wait' }
}

function Row({ v }: { v: any }) {
  const a = v.Archive, st = status(a), live = a.state >= 0
  const url = `https://www.bilibili.com/video/${a.bvid}`
  const open = () => (live ? nav.go('video', { bvid: a.bvid }) : nav.go('creator', { tab: 'upload', bvid: a.bvid }))
  const data = () => nav.go('creator', { tab: 'data', bvid: a.bvid })
  const comments = () => nav.go('creator', { tab: 'comments', bvid: a.bvid })
  const edit = () => nav.go('creator', { tab: 'upload', bvid: a.bvid })
  // 删除要过滑块验证，只能在官方页面里完成
  const remove = async () => {
    if (!(await confirm({ title: '删除这个稿件？', body: <><p>“{a.title}”删除后，播放、点赞、硬币、收藏、评论和弹幕会一起清除，不能恢复。</p><p className={s.note}>B 站要求做滑块验证，下一步在官方稿件页里点删除。</p></>, ok: '去删除', danger: true }))) return
    webPage('https://member.bilibili.com/platform/upload-manager/article', '删除稿件')
  }
  const menu = (): MenuItem[] => [
    { label: '打开视频', icon: <Play size={16} />, disabled: !live, onClick: () => nav.go('video', { bvid: a.bvid }) },
    { label: '复制链接', icon: <Copy size={16} />, onClick: () => void copy(url) },
    { label: '复制 BV 号', icon: <Copy size={16} />, onClick: () => void copy(a.bvid, '已复制 ' + a.bvid) },
    { label: '在浏览器打开', icon: <ExternalLink size={16} />, onClick: () => void window.bili.openExternal(url) },
    { sep: true, label: '' },
    { label: '删除稿件', icon: <Trash2 size={16} />, danger: true, onClick: () => void remove() },
  ]
  return <div className={s.tr} onContextMenu={(e) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, [{ label: '看数据', icon: <ChartColumn size={16} />, disabled: !live, onClick: data }, { label: '管理评论', icon: <MessageSquare size={16} />, disabled: !live, onClick: comments }, { label: '编辑', icon: <PencilLine size={16} />, onClick: edit }, ...menu()]) }}>
    <div className={s.work}>
      <button type="button" className={s.cover} aria-label={'打开 ' + a.title} onClick={open}>
        <Img src={a.cover} w={176} h={99} />
        {!!a.duration && <span className="num">{duration(a.duration)}</span>}
      </button>
      <div className={s.info}>
        <button type="button" className={cx(s.title, 'clamp2', hang(a.title))} title={a.title} onClick={open}>{a.title}</button>
        <div className={s.meta}><span className={cx(s.state, s[st.tone])}>{st.text}</span>{st.next && <span>{st.next}</span>}<span className="num">{dateTime(a.ptime || a.ctime)}</span>{v.typename && <span className="clamp1">{v.typename}</span>}</div>
        {st.tone === 'bad' && <p className={s.reason}>原因：{a.reject_reason}{a.modify_advise && `　修改建议：${a.modify_advise}`}{a.reject_reason_url && <button type="button" onClick={() => webPage(a.reject_reason_url, '审核说明')}>查看说明</button>}</p>}
        {st.tone === 'bad' && <Button small onClick={edit}>修改稿件</Button>}
      </div>
    </div>
    <div className={s.stats}>{COLS.map(([k, t]) => <span key={k} className={s.cell}><small>{t}</small><b className="num">{a.state >= 0 || v.stat?.[k] ? whole(v.stat?.[k]) : '—'}</b></span>)}</div>
    <div className={s.ops}>
      {live && <><Button small kind="ghost" icon={<ChartColumn size={16} />} onClick={data}>数据</Button>
      <Button small kind="ghost" icon={<MessageSquare size={16} />} onClick={comments}>评论</Button></>}
      <Button small kind="ghost" icon={<PencilLine size={16} />} onClick={edit}>编辑</Button>
      <IconButton small label="更多" onClick={(e) => openMenu(e.currentTarget, menu())}><Ellipsis size={16} /></IconButton>
    </div>
  </div>
}
