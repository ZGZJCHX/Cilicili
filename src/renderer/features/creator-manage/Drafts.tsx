import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Image as ImageIcon, Trash2 } from 'lucide-react'
import { Button, Empty, ErrorState, IconButton, Img, Skeleton, confirm, cx, toast, toastError } from '@/ui'
import { ago } from '@/lib/format'
import { nav } from '@/lib/nav'
import { M, REF, api, mget, queryClient, useRefreshOnShow, webPage } from './data'
import { NEW, discard, open, useDrafts } from '@/features/creator-upload/store'
import s from './manage.module.css'

interface Draft { key: string; kind: '视频' | '专栏'; id: number; title: string; cover: string; time: number }

export function Drafts({ tabs }: { tabs: ReactNode }) {
  useRefreshOnShow('drafts')
  const [gone, setGone] = useState<string[]>([])
  // 客户端投稿页里没投完的那份存在本机，B 站的草稿接口里没有它
  const local = useDrafts((x) => x[NEW])
  useEffect(() => { void open(NEW).catch(toastError) }, [])
  const mine = local && (local.form.parts.length || local.form.title.trim()) ? local : null
  const toUpload = () => nav.go('creator', { tab: 'upload' })
  const clear = async () => { if (await confirm({ title: '清空这份草稿？', body: '填好的内容和已上传的视频都会丢掉。', ok: '清空', danger: true })) discard(NEW) }
  const q = useQuery({
    queryKey: ['cm', 'drafts'],
    queryFn: async (): Promise<Draft[]> => {
      const [video, text] = await Promise.all([mget('/x/vupre/web/draft/list'), mget('/x/web/draft/list', { pn: 1, ps: 50 })])
      const one = (kind: Draft['kind']) => (d: any): Draft => ({ key: kind + d.id, kind, id: d.id, title: d.title, cover: d.cover || d.image_urls?.[0] || '', time: d.mtime || d.ctime || 0 })
      return [...(video ?? []).map(one('视频')), ...(text?.artlist?.drafts ?? text?.artlist?.articles ?? []).map(one('专栏'))].sort((a, b) => b.time - a.time)
    },
  })
  const remove = async (d: Draft) => {
    if (!(await confirm({ title: `删除这份${d.kind}草稿？`, body: `“${d.title || '未命名'}”删除后不能恢复。`, ok: '删除', danger: true }))) return
    setGone((g) => [...g, d.key])
    try {
      if (d.kind === '视频') await api.post(M + '/x/vupre/web/draft/delete', { id: d.id }, REF)
      else await api.post(M + '/x/web/draft/delete', { aid: d.id }, REF)
      toast('草稿已删除'); void queryClient.invalidateQueries({ queryKey: ['cm', 'drafts'] })
    } catch (e) { setGone((g) => g.filter((k) => k !== d.key)); toastError(e) }
  }
  const resume = (d: Draft) => webPage(d.kind === '视频' ? 'https://member.bilibili.com/platform/upload/video/frame' : `https://member.bilibili.com/platform/upload/text/new-edit?aid=${d.id}`, '继续编辑草稿')
  const items = q.data?.filter((d) => !gone.includes(d.key)) ?? []
  const body = q.error && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !q.isPending && !items.length && !mine ? <Empty title="没有草稿"><p>没投完的稿件和在 B 站存的草稿会出现在这里。</p><Button kind="primary" onClick={toUpload}>投稿</Button></Empty> : <div className={s.opus}>
    {mine && <div className={s.item}>
      <Thumb src={mine.form.cover?.wide} />
      <button type="button" className={s.itemText} onClick={toUpload}><b className="clamp1">{mine.form.title || '未命名'}</b><span className="clamp1">存在本机{mine.savedAt ? `，${ago(mine.savedAt / 1000)}保存` : ''}</span></button>
      <Button small onClick={toUpload}>继续投稿</Button>
      <IconButton small label="清空草稿" onClick={() => void clear()}><Trash2 size={16} /></IconButton>
    </div>}
    {items.map((d) => <div key={d.key} className={s.item}>
      <Thumb src={d.cover} />
      <button type="button" className={s.itemText} onClick={() => resume(d)}><b className="clamp1">{d.title || '未命名'}</b><span className="clamp1">{d.kind}草稿{d.time ? `，${ago(d.time)}保存` : ''}</span></button>
      <Button small onClick={() => resume(d)}>继续编辑</Button>
      <IconButton small label="删除草稿" onClick={() => void remove(d)}><Trash2 size={16} /></IconButton>
    </div>)}
    {q.isPending && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} h={90} style={{ borderRadius: 'var(--r-in)' }} />)}
  </div>
  return <><div className={s.bar}>{tabs}</div>{body}</>
}
/** 还没有封面时放个图标，免得像没加载出来 */
const Thumb = ({ src }: { src?: string }) => src ? <Img src={src} w={160} h={90} className={s.thumb} /> : <span className={cx(s.thumb, s.noCover)}><ImageIcon size={20} /></span>
