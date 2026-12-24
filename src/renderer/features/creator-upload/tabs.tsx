import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { CircleCheck, Copy, ExternalLink, X } from 'lucide-react'
import { ApiError, M, api } from '@/lib/api'
import { dateTime } from '@/lib/format'
import { useMe } from '@/lib/me'
import { nav } from '@/lib/nav'
import { queryClient } from '@/lib/query'
import { Button, Empty, ErrorState, Page, Segmented, Skeleton, Switch, confirm, cx, toast, toastError, type Option } from '@/ui'
import { CoverField } from './Cover'
import { Parts } from './Parts'
import { useMeta, useTagIdeas, type Season } from './data'
import { DESC_MAX, DYNAMIC_MAX, FIELDS, TAG_LEN, TAG_MAX, TITLE_MAX, asText, buildAdd, buildEdit, explain, len, unsupported, validate, type Field, type Form, type Tri } from './payload'
import { ACTIVE, NEW, addFiles, discard, forget, open, patch, uploads, useDrafts, useUploads } from './store'
import s from './upload.module.css'

const OFFICIAL = M + '/platform/upload/video/frame'
const official = (bvid?: string) => nav.go('web', { url: bvid ? `${OFFICIAL}?type=edit&bvid=${bvid}` : OFFICIAL, title: '官方投稿页' })

export function UploadTab({ bvid }: { /** 有值时是编辑已有稿件 */ bvid?: string }) { return <Editor key={bvid ?? NEW} bvid={bvid} /> }

function Editor({ bvid }: { bvid?: string }) {
  const k = bvid ?? NEW, draft = useDrafts((x) => x[k]), me = useMe()
  const [error, setError] = useState<unknown>(null), [round, again] = useState(0), [done, setDone] = useState<{ bvid: string; title: string; note?: string } | null>(null)
  useEffect(() => {
    if (!me?.isLogin || done) return
    let on = true
    setError(null); open(k).catch((e) => { if (on) setError(e) })
    return () => { on = false }
  }, [k, me?.isLogin, round, done])
  if (me && !me.isLogin) return <Page><ErrorState error={new ApiError(-101, '需要登录')} /></Page>
  // 编辑读不出来时给条出路：别人的稿件、删掉的稿件重试多少次都一样
  if (error) return <Page><ErrorState error={error} onRetry={() => again((n) => n + 1)} />{bvid && <div className={s.ways}><Button kind="ghost" onClick={() => nav.replace('creator', { tab: 'content' })}>回稿件列表</Button><Button kind="ghost" icon={<ExternalLink size={16} />} onClick={() => official(bvid)}>去官方页编辑</Button></div>}</Page>
  if (done) return <Page><Empty face="done" title={bvid ? '修改已提交' : '投稿已提交'}><p>{done.title}</p><p className="selectable">{done.bvid}　审核中，通过后自动公开。{done.note}</p><div className={s.row}><Button kind="primary" onClick={() => nav.replace('creator', { tab: 'content' })}>查看稿件</Button><Button onClick={() => setDone(null)}>{bvid ? '继续修改' : '再投一个'}</Button></div></Empty></Page>
  if (!draft) return <Page><div className={s.cols}><div className={s.col}><Skeleton h={150} style={{ borderRadius: 'var(--r-in)' }} />{[36, 36, 90, 36, 180].map((h, i) => <Skeleton key={i} h={h} style={{ borderRadius: h > 36 ? 'var(--r-in)' : 'var(--r-full)' }} />)}</div><div className={s.col}><Skeleton h="auto" style={{ aspectRatio: '16/9', borderRadius: 'var(--r-in)' }} /><Skeleton h={70} style={{ borderRadius: 'var(--r-in)' }} /><Skeleton h={140} style={{ borderRadius: 'var(--r-in)' }} /></div></div></Page>
  const no = draft.view && unsupported(draft.view)
  if (no) return <Page><Empty title={`这个稿件用了“${no}”设置`}><p>客户端还改不了这类稿件，直接提交可能丢掉这些设置。</p><Button kind="primary" icon={<ExternalLink size={16} />} onClick={() => official(bvid)}>去官方页编辑</Button><Button kind="ghost" onClick={() => nav.replace('creator', { tab: 'content' })}>回稿件列表</Button></Empty></Page>
  return <EditForm k={k} bvid={bvid} onDone={setDone} />
}

const p2 = (n: number) => String(n).padStart(2, '0')
const toLocal = (sec: number) => { const d = new Date(sec * 1000); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}` }
const evening = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(20, 0, 0, 0); return d.getTime() / 1000 }
const NAMES: Record<Field, string> = { parts: '视频', title: '标题', source: '转载出处', type: '分区', tags: '标签', desc: '简介', dynamic: '动态', cover: '封面', statement: '创作声明', dtime: '发布时间', season: '合集' }
const TRI: Option<Tri>[] = [{ value: 'keep', label: '不改动' }, { value: 'on', label: '允许' }, { value: 'off', label: '关闭' }]

function EditForm({ k, bvid, onDone }: { k: string; bvid?: string; onDone(d: { bvid: string; title: string; note?: string }): void }) {
  const { form: f, view, savedAt, restored } = useDrafts((x) => x[k]), tasks = useUploads((x) => x.tasks), meta = useMeta()
  const [tried, setTried] = useState(false), [busy, setBusy] = useState(''), [fail, setFail] = useState(''), [over, setOver] = useState(false), [pickType, setPickType] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  // 草稿在别处被清掉（稿件里的草稿列表）后，别对着空表单继续标红
  useEffect(() => { if (!savedAt) { setTried(false); setFail('') } }, [savedAt])
  const set = (p: Partial<Form>) => patch(k, p)
  const canTime = !view || (!!view.can_edit_delay && f.dtime > 0), mine = tasks.filter((t) => f.parts.some((p) => p.taskId === t.id))
  // 一直算着缺什么：底栏提前写出来，字段下的红字等点过投稿才出现
  const missing = useMemo(() => validate(f, tasks, undefined, { seasonMulti: meta.white.season_add_multip as boolean | undefined, lockTime: !canTime }), [f, tasks, meta.white, canTime])
  const errors = tried ? missing : {}, todo = FIELDS.filter((x) => missing[x] && !(x === 'parts' && f.parts.length && mine.some((t) => ACTIVE.includes(t.state))))
  const types = meta.types.data?.type_list ?? [], marks = meta.pre.data?.neutral_mark.mark_list ?? []
  const typeName = types.find((t) => t.id === f.type)?.name ?? view?.archive.human_type2?.name ?? '', lockType = view?.archive.can_edit_human_type2 === false, lockMark = !!view && (view.archive.creation_statement?.id ?? -1) !== -1
  const live = mine.filter((t) => ACTIVE.includes(t.state)), size = mine.reduce((n, t) => n + t.size, 0), sent = mine.reduce((n, t) => n + t.sent, 0)
  const problem = meta.pre.data?.myinfo.banned ? '账号被封禁，暂时不能投稿' : meta.pre.data && meta.pre.data.myinfo.identify_check.code !== 0 ? meta.pre.data.myinfo.identify_check.msg : ''

  const jump = (field: Field) => { const e = root.current?.querySelector<HTMLElement>(`[data-field="${field}"]`); e?.scrollIntoView({ block: 'center', behavior: 'smooth' }); e?.querySelector<HTMLElement>('input:not([hidden]),textarea,button')?.focus({ preventScroll: true }) }
  const files = (list: File[], replace?: string) => void addFiles(k, list, meta.maxGB * 2 ** 30, replace)
  const copy = () => void window.bili.clipboard.writeText(asText(f, typeName, marks.find((m) => m.id === f.statement)?.content ?? '', f.dtime ? dateTime(f.dtime) : '')).then(() => toast('表单内容已复制'))

  async function submit() {
    if (problem) return toast(problem, { bad: true })
    setTried(true); setFail('')
    const first = FIELDS.find((x) => missing[x])
    if (first) return jump(first)
    try {
      const cover = { ...f.cover! }
      for (const side of ['wide', 'tall'] as const) {
        if (!cover[side].startsWith('data:')) continue
        setBusy('正在上传封面')
        try { cover[side] = (await api.post<{ url: string }>(M + '/x/vu/web/cover/up', undefined, { multipart: { cover: cover[side] }, csrf: 'both', referer: OFFICIAL, timeout: 180000 })).url.replace(/^(http:)?\/\//, 'https://') }
        catch (e) { return setFail('封面没有传上去：' + (e instanceof Error ? e.message : e)) }
      }
      setBusy('正在提交')
      const form = { ...f, cover }
      const r = await uploads.submit(view ? 'edit' : 'add', view ? buildEdit(form, tasks, view) : buildAdd(form, tasks)), b = r.body as any
      if (r.error || b?.code !== 0) return setFail(explain(r.status, b, r.error).text)
      const aid = b.data?.aid ?? view?.archive.aid, id = b.data?.bvid ?? bvid ?? ''
      let note = ''
      if (f.season && aid) {
        setBusy('正在加入合集')
        const byId = new Map(tasks.map((t) => [t.id, t]))
        const episodes = f.parts.map((p) => ({ title: f.parts.length > 1 ? p.title : f.title.trim(), cid: p.taskId ? byId.get(p.taskId)!.cid : p.origin!.cid, aid, charging_pay: 0 }))
        await api.post(M + '/x2/creative/web/season/section/episodes/add', undefined, { json: { sectionId: f.season.section, episodes }, referer: OFFICIAL }).catch((e) => { note = `没能加入合集“${f.season!.title}”：${e.message}` })
      }
      void queryClient.invalidateQueries({ predicate: (q) => /creator|archive/.test(JSON.stringify(q.queryKey)) })
      onDone({ bvid: id, title: f.title, note }); forget(k)
    } catch (e) { setFail(e instanceof Error ? e.message : String(e)) } finally { setBusy('') }
  }
  const drop = (e: React.DragEvent) => {
    setOver(false)
    const list = [...e.dataTransfer.files]
    if (!list.length) return
    e.preventDefault(); files(list)
  }
  const F = (name: Field) => ({ name, error: errors[name] })
  return <Page>
    <div ref={root} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={drop}>
      {(problem || view) && <div className={s.notice} data-bad={!!(problem || view?.archive.reject_reason) || undefined}><span>{problem || (view!.archive.reject_reason ? `被退回：${view!.archive.reject_reason}。改好后提交修改，会重新审核` : `正在编辑 ${bvid}，当前状态：${view!.archive.state_desc}`)}</span>{restored && !problem && <><span>已恢复上次没提交的修改</span><Button small kind="ghost" onClick={() => discard(k)}>还原成稿件原样</Button></>}{view && <span className={s.noticeEnd}><Button small kind="ghost" onClick={() => nav.go('video', { bvid: view.archive.bvid })}>看视频</Button><Button small kind="ghost" onClick={() => nav.replace('creator', { tab: 'upload' })}>投新稿</Button></span>}</div>}
      <div className={s.cols}>
        <div className={s.col}>
          <Row label="视频" {...F('parts')}><Parts k={k} parts={f.parts} view={view} bad={errors.parts} maxGB={meta.maxGB} over={over} onFiles={files} /></Row>
          <Row label="标题" {...F('title')}><Text value={f.title} max={TITLE_MAX} placeholder="一句话说清视频内容" onChange={(title) => set({ title })} /></Row>
          <Row label="类型" {...F('source')}><div className={s.row}><Segmented value={f.copyright} options={[{ value: 1, label: '自制' }, { value: 2, label: '转载' }]} onChange={(c) => set({ copyright: c, ...(lockMark ? {} : c === 2 ? { statement: -2 } : f.statement === -2 ? { statement: null } : {}) })} />{f.copyright === 2 && <div className={s.fill}><Text value={f.source} placeholder="原视频链接，或作者和出处" onChange={(source) => set({ source })} /></div>}</div></Row>
          <Row label="分区" {...F('type')}>{meta.types.error && !types.length ? <Button small onClick={() => void meta.types.refetch()}>分区没加载出来，重试</Button> : f.type && !pickType ? <div className={s.row}><strong className={s.typed}>{typeName || '…'}</strong>{!lockType && <Button small kind="ghost" onClick={() => setPickType(true)}>更换</Button>}</div> : <div className={s.types}>{types.map((t) => <button key={t.id} type="button" aria-pressed={t.id === f.type} onClick={() => { set({ type: t.id }); setPickType(false) }}>{t.name}</button>)}</div>}</Row>
          <Row label="标签" {...F('tags')}><Tags k={k} tags={f.tags} title={f.title} file={mine[0]?.name ?? ''} /></Row>
          <Row label="简介" {...F('desc')}><Text area rows={7} value={f.desc} max={DESC_MAX} placeholder="背景、素材来源、时间轴……" onChange={(desc) => set({ desc })} /></Row>
          <Row label="动态" {...F('dynamic')}><Text area rows={2} value={f.dynamic} max={DYNAMIC_MAX} placeholder="发给粉丝的动态里附带的话，可以不写" onChange={(dynamic) => set({ dynamic })} /></Row>
        </div>
        <div className={s.col}>
          <Row top label="封面" {...F('cover')}><CoverField k={k} cover={f.cover} path={mine[0]?.path} auto={!view} bad={!!errors.cover} onChange={(cover) => set({ cover })} /></Row>
          <Row top label="创作声明" {...F('statement')}><div className={s.marks}>{marks.map((m) => <button key={m.id} type="button" disabled={lockMark} role="radio" aria-checked={m.id === f.statement} onClick={() => set({ statement: m.id })}>{m.content}</button>)}</div>{lockMark ? <p className={s.hint}>声明发布后不能再改。</p> : f.statement !== null && f.statement !== -1 && <p className={s.hint}>会显示在播放页，提交后不能再改。</p>}</Row>
          {canTime && <Row top label="发布时间" {...F('dtime')}>
            <div className={s.row}><Segmented value={f.dtime ? 1 : 0} options={view ? [{ value: 1, label: '定时发布' }] : [{ value: 0, label: '审核通过后' }, { value: 1, label: '定时发布' }]} onChange={(v) => set({ dtime: v ? f.dtime || evening(Date.now() / 1000 < evening(0) - 600 ? 0 : 1) : 0 })} />{!!f.dtime && <input type="datetime-local" className={s.time} aria-label="发布时间" value={toLocal(f.dtime)} min={toLocal(Date.now() / 1000 + 360)} max={toLocal(Date.now() / 1000 + 15 * 86400 - 60)} onChange={(e) => { const t = new Date(e.target.value).getTime() / 1000; if (t) set({ dtime: Math.floor(t) }) }} />}</div>
          </Row>}
          {!view?.in_season && <Row top label="合集" {...F('season')}><SeasonPick list={meta.seasons} f={f} set={set} /></Row>}
          <Row top label="更多设置"><div className={s.opts} data-two={!view || undefined}>
            {view ? <><Opt name="弹幕"><Segmented value={f.danmaku} options={TRI} onChange={(danmaku) => set({ danmaku })} /></Opt><Opt name="评论"><Segmented value={f.reply} options={TRI} onChange={(reply) => set({ reply })} /></Opt></>
              : <><Opt name="允许弹幕"><Switch label="允许弹幕" on={f.danmaku !== 'off'} onChange={(v) => set({ danmaku: v ? 'on' : 'off' })} /></Opt><Opt name="允许评论"><Switch label="允许评论" on={f.reply !== 'off'} onChange={(v) => set({ reply: v ? 'on' : 'off' })} /></Opt></>}
            {meta.white.selected_comment !== false && f.reply !== 'off' && <Opt name="评论精选后才显示"><Switch label="评论精选后才显示" on={f.selection} onChange={(selection) => set({ selection })} /></Opt>}
            {f.copyright === 1 && !view && <Opt name="禁止转载"><Switch label="禁止转载" on={f.noReprint} onChange={(noReprint) => set({ noReprint })} /></Opt>}
            {(view ? !!view.archive.recreate?.auth : !!meta.white.recreate) && <Opt name="允许二次创作"><Switch label="允许二次创作" on={f.recreate} onChange={(recreate) => set({ recreate })} /></Opt>}
            <Opt name="加水印"><Switch label="加水印" on={f.watermark} onChange={(watermark) => set({ watermark })} /></Opt>
            {!!meta.white.can_only_self && <Opt name="仅自己可见"><Switch label="仅自己可见" on={f.onlySelf} onChange={(onlySelf) => set({ onlySelf })} /></Opt>}
            {!!meta.white.dolby && <Opt name="杜比音效"><Switch label="杜比音效" on={f.dolby} onChange={(dolby) => set({ dolby })} /></Opt>}
            {!!meta.white.lossless_music && <Opt name="Hi-Res 无损音质"><Switch label="Hi-Res 无损音质" on={f.lossless} onChange={(lossless) => set({ lossless })} /></Opt>}
          </div></Row>
        </div>
      </div>
      <div className={cx('float', s.bar)}>
        {fail ? <div className={s.fail} role="alert"><strong>{fail}</strong><Button small icon={<Copy size={16} />} onClick={copy}>复制表单内容</Button><Button small icon={<ExternalLink size={16} />} onClick={() => official(bvid)}>改用官方投稿页</Button></div>
          : <div className={cx(s.status, 'num')}>{busy ? <span>{busy}</span> : <>
            {!!live.length && <span>上传中 {Math.floor((sent / (size || 1)) * 100)}%，传完就能{view ? '提交' : '投稿'}</span>}
            {todo.length ? <span className={s.todo} data-bad={tried || undefined}>
              {/* 视频已经选了但有问题（失败、暂停、记录丢了）：直接写问题，不算“缺” */}
              {!!f.parts.length && todo.includes('parts') && <button type="button" onClick={() => jump('parts')}>{missing.parts}</button>}
              {todo.some((x) => x !== 'parts' || !f.parts.length) && <>还缺{todo.filter((x) => x !== 'parts' || !f.parts.length).map((x) => <button key={x} type="button" title={missing[x]} onClick={() => jump(x)}>{NAMES[x]}</button>)}</>}
            </span> : !live.length && <span>{view ? '改好后提交，会重新审核' : '填好了，可以投稿'}</span>}
            {!!savedAt && <small>草稿已保存 {dateTime(savedAt / 1000).slice(11)}</small>}
          </>}</div>}
        {!fail && <Button kind="ghost" icon={<Copy size={16} />} onClick={copy}>复制表单</Button>}
        {!!savedAt && <Button kind="ghost" disabled={!!busy} onClick={async () => { if (await confirm({ title: view ? '还原成稿件原来的内容？' : '清空这份草稿？', body: '填好的内容和已上传的视频都会丢掉。', ok: view ? '还原' : '清空', danger: true })) { discard(k); setTried(false); setFail('') } }}>{view ? '还原' : '清空'}</Button>}
        <Button kind="primary" busy={!!busy} onClick={() => void submit().catch(toastError)}>{view ? '提交修改' : f.dtime ? '定时投稿' : '投稿'}</Button>
      </div>
    </div>
  </Page>
}

function Row({ label, name, error, top, children }: { label: string; name?: Field; error?: string; /** 标签在上方 */ top?: boolean; children: ReactNode }) {
  return <section className={s.field} data-top={top || undefined} data-field={name} data-bad={error ? true : undefined}><h2>{label}</h2><div>{children}{error && <p className={s.err} role="alert">{error}</p>}</div></section>
}
const Opt = ({ name, children }: { name: string; children: ReactNode }) => <div className={s.opt}><span>{name}</span>{children}</div>
function Text({ value, onChange, max, placeholder, area, rows }: { value: string; onChange(v: string): void; max?: number; placeholder?: string; area?: boolean; rows?: number }) {
  const n = len(value), p = { value, placeholder, 'aria-label': placeholder, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value) }
  return <div className={s.text} data-area={area || undefined}>{area ? <textarea style={{ '--rows': rows ?? 2 } as CSSProperties} {...p} /> : <input {...p} />}{max && <small className="num" data-bad={n > max || undefined}>{n}/{max}</small>}</div>
}
function Tags({ k, tags, title, file }: { k: string; tags: string[]; title: string; file: string }) {
  const [v, setV] = useState(''), [slow, setSlow] = useState(title)
  useEffect(() => { const t = setTimeout(() => setSlow(title.trim()), 800); return () => clearTimeout(t) }, [title])
  const ideas = (useTagIdeas(slow, file).data ?? []).filter((t) => !tags.includes(t)).slice(0, 10), full = tags.length >= TAG_MAX
  const add = (raw: string) => {
    const list = raw.split(/[,，\n]/).map((t) => t.trim().replace(/^#|#$/g, '')).filter(Boolean)
    const long = list.find((t) => len(t) > TAG_LEN)
    if (long) return toast(`“${long.slice(0, 12)}…”太长，标签最多 ${TAG_LEN} 字`, { bad: true })
    patch(k, (f) => ({ tags: [...new Set([...f.tags, ...list])].slice(0, TAG_MAX) })); setV('')
  }
  const drop = (t: string) => patch(k, (f) => ({ tags: f.tags.filter((x) => x !== t) }))
  return <><div className={s.tags}>{tags.map((t) => <span key={t} className={s.tag}>{t}<button type="button" aria-label={'移除标签 ' + t} onClick={() => drop(t)}><X size={13} /></button></span>)}
    <input value={v} disabled={full} aria-label="添加标签" placeholder={full ? '' : tags.length ? '继续添加' : '输入后按回车添加'} onChange={(e) => (/[,，]/.test(e.target.value) ? add(e.target.value) : setV(e.target.value))} onBlur={() => v.trim() && add(v)} onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); if (v.trim()) add(v) } else if (e.key === 'Backspace' && !v && tags.length) drop(tags.at(-1)!) }} />
    <small className="num">{tags.length}/{TAG_MAX}</small></div>
    {!full && !!ideas.length && <div className={s.ideas}><span>推荐</span>{ideas.map((t) => <button key={t} type="button" onClick={() => add(t)}>{t}</button>)}</div>}</>
}
function SeasonPick({ list, f, set }: { list: Season[]; f: Form; set(p: Partial<Form>): void }) {
  const items = list.flatMap((x) => { const all = x.sections?.sections ?? []; return all.map((c) => ({ id: x.season.id, section: c.id, title: all.length > 1 ? `${x.season.title} · ${c.title}` : x.season.title })) })
  if (!items.length) return <p className={s.hint}>还没有合集，建好后这里可以直接选。</p>
  return <><div className={s.marks}><button type="button" role="radio" aria-checked={!f.season} onClick={() => set({ season: null })}>不加入</button>{items.map((x) => <button key={x.section} type="button" role="radio" aria-checked={f.season?.section === x.section} onClick={() => set({ season: x })}>{x.title}</button>)}</div>
    {f.season && <div className={s.opts}><Opt name="不推送给粉丝"><Switch label="不推送给粉丝" on={f.quiet} onChange={(quiet) => set({ quiet })} /></Opt></div>}</>
}
