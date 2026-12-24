import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Clock, CircleDollarSign, Copy, Ellipsis, ExternalLink, Image as ImageIcon, Link, Repeat2, Share2, Star, ThumbsUp } from 'lucide-react'
import { A, api } from '@/lib/api'
import { count } from '@/lib/format'
import { getMe } from '@/lib/me'
import { Button, Tip, openMenu, toast, toastError } from '@/ui'
import { openComposer } from '@/features/composer'
import { openImages } from '@/features/viewer'
import { bounce } from '@/features/comments/bounce'
import { CoinDialog, FavDialog } from './Dialogs'
import { fail, patchRelation, patchStat, useLater, webUrl, type Relation, type View } from './data'
import s from './video.module.css'

export const needLogin = async () => { const me = await getMe().catch(() => null); if (me?.isLogin) return true; window.dispatchEvent(new Event('app:login')); return false }
const HOLD = 1450
/** 三连进度环；只有前三个按钮会转 */
const Ring = ({ children }: { children: ReactNode }) => <span className={s.ring}>{children}<svg viewBox="0 0 36 36" aria-hidden><circle cx="18" cy="18" r="16" pathLength={100} /></svg></span>

export function Actions({ v, rel, page }: { v: View; rel?: Relation; page: number }) {
  const [dlg, setDlg] = useState<'coin' | 'fav' | null>(null), [hold, setHold] = useState(false)
  const timer = useRef(0), fired = useRef(false), liking = useRef(false), box = useRef<HTMLDivElement>(null)
  const later = useLater((x) => !!x[v.bvid])
  // 点亮的那一刻弹一下，不管是点的、投的还是三连来的；别处已经点亮的不弹
  const lit = [!!rel?.like, !!rel?.coin, !!rel?.favorite], was = useRef<boolean[] | null>(null)
  useEffect(() => { if (!rel) return; if (was.current) lit.forEach((on, i) => { if (on && !was.current![i]) bounce(box.current?.querySelectorAll('[data-triple]')[i]) }); was.current = lit }, [rel])
  useEffect(() => () => clearTimeout(timer.current), [])
  const like = async () => {
    if (liking.current || !(await needLogin())) return
    liking.current = true
    const on = !rel?.like
    patchRelation(v.bvid, { like: on }); patchStat(v.bvid, { like: on ? 1 : -1 })
    try { await api.post(A + '/x/web-interface/archive/like', { aid: v.aid, like: on ? 1 : 2 }) } catch (e) { patchRelation(v.bvid, { like: !on }); patchStat(v.bvid, { like: on ? -1 : 1 }); fail(e) } finally { liking.current = false }
  }
  const triple = async () => {
    if (!(await needLogin())) return
    if (rel?.like && rel.favorite && rel.coin >= (v.copyright === 2 ? 1 : 2)) return toast('已经三连过了')
    try {
      const d = await api.post<{ like: boolean; coin: boolean; fav: boolean; multiply: number }>(A + '/x/web-interface/archive/like/triple', { aid: v.aid })
      const coins = d.coin ? d.multiply || 0 : 0
      patchStat(v.bvid, { like: d.like && !rel?.like ? 1 : 0, coin: coins, favorite: d.fav && !rel?.favorite ? 1 : 0 })
      patchRelation(v.bvid, { like: d.like || !!rel?.like, favorite: d.fav || !!rel?.favorite, coin: Math.min(2, (rel?.coin ?? 0) + coins) })
      if (!(d.like && d.coin && d.fav)) toast(d.like && d.fav ? '点赞和收藏已完成，硬币没投出去' : '三连没有全部成功', { bad: true })
    } catch (e) { fail(e) }
  }
  const down = (e: React.PointerEvent) => { if (e.button) return; fired.current = false; setHold(true); timer.current = window.setTimeout(() => { fired.current = true; setHold(false); void triple() }, HOLD) }
  const up = () => { clearTimeout(timer.current); setHold(false) }
  const openCoin = async () => { if (!(await needLogin()) || !rel) return; if (rel.coin >= (v.copyright === 2 ? 1 : 2)) toast('这个视频的硬币已经投满'); else setDlg('coin') }
  const toggleLater = async () => {
    if (!(await needLogin())) return
    const set = (on: boolean) => useLater.setState({ [v.bvid]: on })
    set(!later)
    try { await api.post(A + '/x/v2/history/toview/' + (later ? 'del' : 'add'), { aid: v.aid }) } catch (e) { set(later); toastError(e) }
  }
  const url = webUrl(v.bvid, page)
  const shared = () => void api.post(A + '/x/web-interface/share/add', { aid: v.aid }).then(() => patchStat(v.bvid, { share: 1 }), () => {})
  const copy = (t: string, msg: string) => window.bili.clipboard.writeText(t).then(() => { toast(msg); shared() }, toastError)
  const repost = async () => {
    if (!(await needLogin())) return
    try {
      const d = await api.get(A + '/x/polymer/web-dynamic/v1/detail', { rid: v.aid, type: 8 })
      if (!d?.item?.id_str) throw new Error('这个视频没有对应的动态，没法转发')
      openComposer({ repost: { id: d.item.id_str, author: v.owner.name, text: v.title } })
    } catch (e) { toastError(e) }
  }
  return <div ref={box} className={s.acts} data-hold={hold || undefined}>
    <Tip text="点赞，长按三连"><Button className={s.act} data-triple aria-pressed={lit[0]} aria-label={`点赞 ${count(v.stat.like)}`} onPointerDown={down} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} onClick={() => { if (fired.current) fired.current = false; else void like() }} icon={<Ring><ThumbsUp size={20} /></Ring>}>{v.stat.like ? count(v.stat.like) : '点赞'}</Button></Tip>
    <Tip text={rel?.coin ? `已投 ${rel.coin} 枚硬币` : '投币'}><Button className={s.act} data-triple aria-pressed={lit[1]} aria-label={`投币 ${count(v.stat.coin)}`} onClick={openCoin} icon={<Ring><CircleDollarSign size={20} /></Ring>}>{v.stat.coin ? count(v.stat.coin) : '投币'}</Button></Tip>
    <Tip text={lit[2] ? '已收藏，点开改收藏夹' : '收藏'}><Button className={s.act} data-triple aria-pressed={lit[2]} aria-label={`收藏 ${count(v.stat.favorite)}`} onClick={async () => { if (await needLogin()) setDlg('fav') }} icon={<Ring><Star size={20} /></Ring>}>{v.stat.favorite ? count(v.stat.favorite) : '收藏'}</Button></Tip>
    <Tip text="分享"><Button className={s.act} aria-label={`分享 ${count(v.stat.share)}`} onClick={(e) => openMenu(e.currentTarget, [
      { label: '复制链接', icon: <Link size={16} />, onClick: () => copy(url, '链接已复制') },
      { label: '复制标题和链接', icon: <Copy size={16} />, onClick: () => copy(`${v.title}\n${url}`, '标题和链接已复制') },
      { label: '转发到动态', icon: <Repeat2 size={16} />, onClick: repost },
    ])} icon={<Ring><Share2 size={20} /></Ring>}>{v.stat.share ? count(v.stat.share) : '分享'}</Button></Tip>
    <Tip text={later ? '移出稍后再看' : '稍后再看'}><Button className={s.act} aria-label="稍后再看" aria-pressed={later} onClick={toggleLater} icon={<Ring>{later ? <Check size={20} /> : <Clock size={20} />}</Ring>}>{later ? '已加入' : '稍后看'}</Button></Tip>
    <Button className={s.act} onClick={(e) => openMenu(e.currentTarget, [
      { label: '查看封面', icon: <ImageIcon size={16} />, onClick: () => openImages([v.pic]) },
      { label: '在浏览器中打开', icon: <ExternalLink size={16} />, onClick: () => window.bili.openExternal(url) },
    ])} icon={<Ring><Ellipsis size={20} /></Ring>}>更多</Button>
    {dlg === 'coin' && rel && <CoinDialog v={v} rel={rel} onClose={() => setDlg(null)} />}
    {dlg === 'fav' && <FavDialog v={v} onClose={() => setDlg(null)} />}
  </div>
}
