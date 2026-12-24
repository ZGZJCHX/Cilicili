import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { A, api } from '@/lib/api'
import { every } from '@/lib/idle'
import { useMe } from '@/lib/me'
import { setSettings, useSettings } from '@/lib/settings'
import type { Settings } from '@shared/ipc'
import { createDanmaku, type DanmakuEngine, type DanmakuItem } from '@/features/danmaku/engine'
import { Button, ErrorState, IconButton, Segmented, Skeleton, toast, toastError } from '@/ui'
import { Group, Range, Row, Toggle } from './Row'
import s from './settings.module.css'

const set = (p: Partial<Settings['danmaku']>) => void setSettings({ danmaku: p }).catch(toastError)
const pct = (v: number) => Math.round(v * 100) + '%'

const SAMPLES: [string, number, number?][] = [
  ['前排', 1], ['这个转场好丝滑', 1], ['哈哈哈哈哈哈', 1, 0xffd302], ['UP 主更新了', 5, 0x00cd00], ['这段配乐叫什么', 1],
  ['高能预警', 1, 0xfe0302], ['底部弹幕长这样', 4], ['看了三遍还是好看', 1], ['4K 画质太清楚了', 1, 0x89d5ff], ['下次一定', 1],
]

/** 用和播放器同一个引擎，改设置马上看到效果 */
function Preview({ o }: { o: Settings['danmaku'] }) {
  const box = useRef<HTMLDivElement>(null), engine = useRef<DanmakuEngine | null>(null), opt = useRef(o)
  opt.current = o
  useEffect(() => {
    const e = createDanmaku(box.current!, opt.current)
    engine.current = e
    e.setVisible(opt.current.on)
    let i = 0
    const send = () => {
      if (!opt.current.on) return
      const [text, mode, color] = SAMPLES[i % SAMPLES.length]
      e.push({ id: 'preview' + i, time: 0, text, mode, size: 25, color: color ?? 0xffffff, weight: 10 } satisfies DanmakuItem)
      i++
    }
    send(); send()
    // 让路时不再补新弹幕，画完就停
    const stop = every(650, send)
    return () => { stop(); e.destroy(); engine.current = null }
  }, [])
  useEffect(() => { engine.current?.setOptions(o); engine.current?.setVisible(o.on) }, [o])
  return <figure className={s.preview}>
    <div className={s.screen}><div ref={box} className={s.canvas} />{!o.on && <span>弹幕已关闭</span>}</div>
    <figcaption>预览</figcaption>
  </figure>
}

interface Rule { id: number; type: number; filter: string }
const KINDS = [{ value: 0, label: '关键词' }, { value: 1, label: '正则' }, { value: 2, label: '用户' }]
const KEY = ['dm-filter']

function BlockList() {
  const me = useMe(), qc = useQueryClient()
  const [kind, setKind] = useState(0), [text, setText] = useState('')
  const q = useQuery({ queryKey: KEY, enabled: !!me?.isLogin, queryFn: () => api.get<{ rule: Rule[] | null }>(A + '/x/dm/filter/user').then((d) => d?.rule ?? []) })
  const patch = (f: (l: Rule[]) => Rule[]) => qc.setQueryData<Rule[]>(KEY, (l) => f(l ?? []))
  const add = useMutation({
    mutationFn: (r: Rule) => api.post<{ id: number }>(A + '/x/dm/filter/user/add', { type: r.type, filter: r.filter }),
    onMutate: (r) => patch((l) => [r, ...l]),
    onSuccess: (d, r) => patch((l) => l.map((x) => (x.id === r.id ? { ...x, id: d?.id ?? x.id } : x))),
    onError: (e, r) => { patch((l) => l.filter((x) => x.id !== r.id)); setText((t) => t || r.filter); toastError(e) },
  })
  const del = useMutation({
    mutationFn: (r: Rule) => api.post(A + '/x/dm/filter/user/del', { ids: r.id }),
    onMutate: (r) => patch((l) => l.filter((x) => x.id !== r.id)),
    onSuccess: (_d, r) => toast('已移除屏蔽词', { action: { label: '撤销', onClick: () => add.mutate({ ...r, id: -Date.now() }) } }),
    onError: (e, r) => { patch((l) => [r, ...l]); toastError(e) },
  })
  const submit = () => {
    const filter = text.trim()
    if (!filter) return
    if (q.data?.some((r) => r.type === kind && r.filter === filter)) return toast('这条已经在屏蔽列表里')
    setText(''); add.mutate({ id: -Date.now(), type: kind, filter })
  }
  return <Group title="屏蔽词">
    {me && !me.isLogin ? <p className={s.note}>登录后可以管理屏蔽词，和手机、网页共用一份。</p> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <>
      <form className={s.add} onSubmit={(e) => { e.preventDefault(); submit() }}>
        <Segmented<number> value={kind} onChange={setKind} options={KINDS} />
        <input aria-label="屏蔽内容" value={text} onChange={(e) => setText(e.target.value)} placeholder={kind === 0 ? '要屏蔽的词' : kind === 1 ? '正则表达式，如 ^哈+$' : '发送者的哈希值'} />
        <Button type="submit" disabled={!text.trim()}>添加</Button>
      </form>
      {!q.data ? <div className={s.chips}>{[90, 130, 70].map((w) => <Skeleton key={w} w={w} h={28} style={{ borderRadius: 'var(--r-full)' }} />)}</div>
        : !q.data.length ? <p className={s.note}>还没有屏蔽词。在这里添加后，手机和网页上也会生效。</p>
          : <ul className={s.chips}>{q.data.map((r) => <li key={r.id}>{r.type > 0 && <em>{KINDS[r.type]?.label}</em>}<span className="clamp1" title={r.filter}>{r.filter}</span><IconButton small label={'移除 ' + r.filter} disabled={r.id < 0} onClick={() => del.mutate(r)}><X size={13} /></IconButton></li>)}</ul>}
    </>}
  </Group>
}

export function Danmaku() {
  const o = useSettings((x) => x.danmaku)
  return <div className={s.dm}>
    <Preview o={o} />
    <div className={s.dmOptions}>
      <Group title="样式">
        <Toggle title="显示弹幕" on={o.on} onChange={(v) => set({ on: v })} />
        <Range title="不透明度" value={o.opacity} min={0.1} max={1} step={0.05} format={pct} onChange={(v) => set({ opacity: v })} />
        <Range title="字号" value={o.scale} min={0.5} max={1.8} step={0.05} format={pct} onChange={(v) => set({ scale: v })} />
        <Range title="滚动速度" value={o.speed} min={0.5} max={2} step={0.1} format={(v) => v.toFixed(1) + ' 倍'} onChange={(v) => set({ speed: v })} />
        <Range title="显示区域" value={o.area} min={0.25} max={1} step={0.25} format={(v) => (v >= 1 ? '全屏' : v === 0.5 ? '半屏' : pct(v))} onChange={(v) => set({ area: v })} />
        <Row title="密度"><Segmented<Settings['danmaku']['density']> value={o.density} onChange={(v) => set({ density: v })} options={[{ value: 'less', label: '少' }, { value: 'normal', label: '适中' }, { value: 'all', label: '全部' }]} /></Row>
        <Toggle title="粗体" on={o.bold} onChange={(v) => set({ bold: v })} />
      </Group>
      <Group title="过滤">
        <Toggle title="滚动弹幕" on={o.scroll} onChange={(v) => set({ scroll: v })} />
        <Toggle title="顶部弹幕" on={o.top} onChange={(v) => set({ top: v })} />
        <Toggle title="底部弹幕" on={o.bottom} onChange={(v) => set({ bottom: v })} />
        <Toggle title="彩色弹幕" on={o.colorful} onChange={(v) => set({ colorful: v })} />
        <Range title="智能屏蔽等级" value={o.weight} min={0} max={11} step={1} format={(v) => (v === 0 ? '关闭' : v + ' 级')} onChange={(v) => set({ weight: v })} />
      </Group>
      <BlockList />
    </div>
  </div>
}
