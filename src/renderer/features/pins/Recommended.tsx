/** 弹窗顶上的一行推荐：点一下就固定，空出的位置补上下一位 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Pin as PinIcon } from 'lucide-react'
import { A, api } from '@/lib/api'
import { useMe } from '@/lib/me'
import { pinsApi, usePins, type Pin } from '@/lib/pins'
import { Avatar, Skeleton } from '@/ui'
import { useFollows } from './follows'
import { arrange, recommend, type Watch } from './recommend'
import s from './pins.module.css'

const MIN = 160, GAP = 8, KEEP = 15 * 60e3, OLD = 60 * 86400
/** 最近的观看记录，只留在内存里。中途失败就用已取到的 */
async function loadHistory(): Promise<Watch[]> {
  const out: Watch[] = [], now = Date.now() / 1000
  let cur: Record<string, unknown> = {}
  for (let page = 0; page < 6; page++) {
    const d = await api.get(A + '/x/web-interface/history/cursor', { type: 'archive', ps: 30, ...cur }).catch((e) => { if (!page) throw e; return null })
    if (!d?.list?.length) break
    for (const h of d.list) if (h.author_mid) out.push({ mid: Number(h.author_mid), at: h.view_at, progress: h.progress, duration: h.duration })
    if (!d.cursor?.max || now - d.cursor.view_at > OLD) break // 两个月前的已经没什么分量
    cur = { max: d.cursor.max, view_at: d.cursor.view_at, business: d.cursor.business }
  }
  return out
}

export function Recommended({ pins, onPin }: { pins: Pin[]; onPin(p: Pin): void }) {
  const me = useMe(), enabled = !!me?.isLogin
  const follows = useFollows()
  const history = useQuery({ queryKey: ['pins', 'history', me?.mid], enabled, staleTime: KEEP, queryFn: loadHistory })
  const visits = useQuery({ queryKey: ['pins', 'visits', me?.mid], enabled, staleTime: KEEP, queryFn: async () => (await pinsApi.defaults()).map((x) => x.mid) })
  const ready = !!follows.data && !history.isPending && !visits.isPending
  // 更新时间在翻动态时会陆续进来，只取一次，免得推荐跟着换位
  const snap = useMemo(() => ({ latest: usePins.getState().latest, now: Date.now() / 1000 }), [ready])
  const ranked = useMemo(() => (ready ? recommend({ follows: follows.data!, pinned: pins.map((x) => x.mid), history: history.data, visits: visits.data, ...snap }) : []), [ready, follows.data, history.data, visits.data, pins, snap])

  const box = useRef<HTMLDivElement>(null), [n, setN] = useState(0), slots = useRef<number[]>([])
  const hide = ready ? !ranked.length : !!follows.error || me?.isLogin === false
  useLayoutEffect(() => {
    const e = box.current
    if (!e) return
    const fit = () => setN(Math.max(1, Math.floor((e.clientWidth + GAP) / (MIN + GAP))))
    fit(); const ro = new ResizeObserver(fit); ro.observe(e); return () => ro.disconnect()
  }, [hide])
  const list = arrange(slots.current, ranked.slice(0, n))
  useEffect(() => { slots.current = list.map((x) => x.mid) })
  if (hide) return null
  return <section className={s.rec} aria-label="推荐固定" aria-busy={!ready}>
    <h3>推荐</h3>
    <div ref={box} className={s.recs} style={{ gridTemplateColumns: `repeat(${n || 1}, minmax(0, 1fr))` }}>
      {!ready ? Array.from({ length: n }, (_, i) => <div key={i} className={s.cand}><Skeleton w={32} h={32} r="50%" style={{ flex: 'none' }} /><span className={s.who}><Skeleton w="70%" /><Skeleton w="90%" h={10} style={{ marginTop: 8 }} /></span></div>)
        // 按位置取 key，固定后键盘焦点留在原处；连点的第二下不算，免得误固定补上来的那位
        : list.map((x, i) => <button key={i} type="button" className={s.cand} aria-label={`固定 ${x.name}，${x.reason}`} onClick={(e) => { if (e.detail < 2) onPin({ mid: x.mid, name: x.name, face: x.face }) }}>
          <span key={x.mid} className={s.fill}><span className={s.face}><Avatar src={x.face} size={32} /><i><PinIcon size={16} /></i></span><span className={s.who}><b className="clamp1">{x.name}</b><small className="clamp1">{x.reason}</small></span></span></button>)}
    </div>
  </section>
}
