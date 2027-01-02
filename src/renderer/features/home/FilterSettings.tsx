/** 设置页里的“推荐过滤” */
import { useEffect, useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import type { BlockRequest, FeedFilter } from '../../../main/features/_feed-core'
import { Button, ErrorState, Skeleton, toast, toastError } from '@/ui'
import { clean, feedApi, useFeed, useSync } from './store'
import { AppLogin } from './AppLogin'
import s from './home.module.css'

const KEY = ['home', 'filter']

function NumberLine({ label, note, unit, value, max, onSave }: { label: string; note?: string; unit: string; value: number; max: number; onSave(n: number): void }) {
  const [v, set] = useState(String(value))
  useEffect(() => set(String(value)), [value])
  const commit = () => { const n = Number(v); if (v.trim() === '' || !Number.isFinite(n) || n < 0) return set(String(value)); const x = Math.min(max, n); set(String(x)); if (x !== value) onSave(x) }
  return <label className={s.line}><span>{label}{note && <p>{note}</p>}</span><span className={s.numbox}><input type="number" className="num" min={0} max={max} step="any" value={v} onChange={(e) => set(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />{unit}</span></label>
}

function Words({ title, items, placeholder, empty, onAdd, onRemove }: { title: string; items: { id: string; name: string }[]; placeholder?: string; empty: string; onAdd?(v: string[]): void; onRemove(id: string): void }) {
  const [v, set] = useState('')
  const typed = v.trim().toLowerCase()
  // 输入时顺便筛出已有的，几百个标签也好找；新加的排在前面
  const list = [...items].reverse().filter((x) => !typed || x.name.toLowerCase().includes(typed))
  const add = () => { const a = v.split(/[,，、\n]/).map((x) => x.trim()).filter(Boolean); if (a.length) { onAdd!(a); set('') } }
  return <section>
    <div className={s.shead}><h3>{title}<span className="num">{items.length}</span></h3></div>
    {(onAdd || items.length > 20) && <div className={s.add}><label><input value={v} placeholder={placeholder} aria-label={placeholder} onChange={(e) => set(e.target.value)} onKeyDown={(e) => { if (onAdd && e.key === 'Enter' && !e.nativeEvent.isComposing) add() }} /></label>{onAdd && <Button icon={<Plus size={15} />} disabled={!typed || items.some((x) => x.name.toLowerCase() === typed)} onClick={add}>屏蔽</Button>}</div>}
    {list.length ? <div className={s.cloud}>{list.map((x) => <span key={x.id} className={s.word}><span className="clamp1">{x.name}</span><button type="button" aria-label={'取消屏蔽 ' + x.name} onClick={() => onRemove(x.id)}><X size={13} /></button></span>)}</div> : <p className={s.hint}>{typed ? '没有匹配的，可以直接屏蔽' : empty}</p>}
  </section>
}

function AppSource(): ReactNode {
  const [login, setLogin] = useState(false)
  const live = useFeed((x) => x.status)
  const q = useQuery({ queryKey: ['home', 'status', live], queryFn: feedApi.status })
  const st = q.data
  return <section>
    <div className={s.shead}><h3>手机端推荐</h3>{st && (st.auth === 'ok' ? <Button small onClick={() => void window.bili.invoke('feed:appOff').then(() => q.refetch(), (e) => toastError(clean(e)))}>停用</Button> : <Button small onClick={() => setLogin(true)}>扫码启用</Button>)}</div>
    <p className={s.hint}>{!st ? ' ' : st.auth !== 'ok' ? '未启用，首页正在使用网页推荐' : st.pausedUntil ? '暂时连不上，先用网页推荐，稍后自动恢复' : '已启用'}</p>
    {login && <AppLogin onClose={() => { setLogin(false); void q.refetch() }} />}
  </section>
}

function Sync() {
  const x = useSync()
  return <section>
    <div className={s.shead}><h3>跟随账号</h3>{x.state !== 'off' && <Button small disabled={x.state === 'busy'} onClick={() => void window.bili.invoke('feed:syncNow')}>{x.state === 'error' ? '重试' : '立即同步'}</Button>}</div>
    <p className={s.hint}>{x.state === 'off' ? '登录后，屏蔽的标签、标题词和 UP 主会跟着账号走' : x.state === 'busy' ? '正在同步' : x.state === 'error' ? `没同步成功：${x.message}。屏蔽仍在这台电脑上生效` : '屏蔽的标签、标题词和 UP 主已存进账号，换电脑登录也在'}</p>
  </section>
}

export default function FilterSettings() {
  const qc = useQueryClient(), synced = useSync((x) => x.at)
  // 从账号带来了新的屏蔽
  useEffect(() => void qc.invalidateQueries({ queryKey: KEY }), [synced])
  const q = useQuery({ queryKey: KEY, queryFn: () => window.bili.invoke<FeedFilter>('feed:filter'), staleTime: 0 })
  const run = (p: Promise<unknown>) => p.then(() => qc.invalidateQueries({ queryKey: KEY }), (e) => toastError(clean(e)))
  const patch = (x: Partial<FeedFilter>) => void run(window.bili.invoke('feed:setFilter', x))
  const add = (x: BlockRequest) => void run(feedApi.block(x))
  const remove = (x: BlockRequest, name: string) => run(feedApi.unblock(x)).then(() => toast(`已取消屏蔽 ${name}`, { action: { label: '撤销', onClick: () => add(x) } }))
  if (q.isError) return <ErrorState error={clean(q.error)} onRetry={() => void q.refetch()} />
  if (!q.data) return <div className={s.set} data-wide>{[0, 1, 2].map((i) => <Skeleton key={i} h={96} style={{ borderRadius: 'var(--r-in)' }} />)}</div>
  const f = q.data
  const words = (a: string[]) => a.map((x) => ({ id: x, name: x }))
  return <div className={s.set} data-wide><div>
    <AppSource />
    <Sync />
    <section>
      <div className={s.shead}><h3>质量门槛</h3><Button small kind="ghost" onClick={() => void run(window.bili.invoke('feed:resetQuality'))}>恢复默认</Button></div>
      <p className={s.hint}>已关注的 UP 主不受这三项限制</p>
      <NumberLine label="最低播放量" unit="次" max={1e8} value={f.qualityMinView} onSave={(n) => patch({ qualityMinView: Math.round(n) })} />
      <NumberLine label="发布超过一天后的最低播放量" unit="次" max={1e8} value={f.qualityMinViewAfter24h} onSave={(n) => patch({ qualityMinViewAfter24h: Math.round(n) })} />
      <NumberLine label="最低点赞率" note="点赞数占播放量的比例" unit="%" max={100} value={Math.round(f.qualityMinLikeRatio * 1e4) / 100} onSave={(n) => patch({ qualityMinLikeRatio: n / 100 })} />
    </section>
    <Words title="标题屏蔽词" placeholder="输入标题里的词" empty="还没有屏蔽词" items={words(f.blockTitleWords)} onAdd={(w) => add({ words: w })} onRemove={(x) => remove({ words: [x] }, x)} />
    <Words title="屏蔽的 UP 主" placeholder="查找 UP 主" empty="在首页视频的“不感兴趣”里可以屏蔽 UP 主" items={f.blockUps.map((u) => ({ id: String(u.mid), name: u.name || 'UID ' + u.mid }))} onRemove={(id) => { const u = f.blockUps.find((x) => String(x.mid) === id)!; remove({ ups: [u] }, u.name) }} />
    {f.hideVideos.length > 0 && <section className={s.line}><span><h3>单独隐藏的视频</h3><p className="num">{f.hideVideos.length} 条</p></span><Button small onClick={() => { const videos = f.hideVideos; run(feedApi.unblock({ videos })).then(() => toast('已清空', { action: { label: '撤销', onClick: () => add({ videos }) } })) }}>清空</Button></section>}
    </div><div>
    <Words title="屏蔽标签" placeholder="输入标签，查找或屏蔽" empty="还没有屏蔽标签" items={words([...new Set([...f.blockTags, ...f.blockTagsInTitle])])} onAdd={(tags) => add({ tags })} onRemove={(x) => remove({ tags: [x] }, x)} />
    </div>
  </div>
}
