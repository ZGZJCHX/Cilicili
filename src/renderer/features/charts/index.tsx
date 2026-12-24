/** 创作中心用的图表（SVG，跟随主题变量，带悬停读数）。 */
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { count } from '@/lib/format'
import { pickLabels, ticks } from './scale'
import s from './charts.module.css'

export interface Series { name: string; values: (number | null)[]; color?: string; dashed?: boolean }
/** 固定顺序的数据色，只在图表内部有效 */
const COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)']
const colorOf = (x: Series, i: number) => x.color ?? (x.dashed ? 'var(--text-2)' : COLORS[i % COLORS.length])
/** 第三条线起加虚线，不只靠颜色分辨 */
const dash = (x: Series, i: number) => x.dashed || i >= 2 || undefined
const full = (n: number) => n.toLocaleString('zh-CN')

/**
 * 折线/面积图：labels 与每个 series 的 values 等长；自适应父容器宽度。
 * 鼠标移动或聚焦后按左右键读数。marks 在横轴上方标出事件（如发布稿件）；note 往读数框里追加内容。
 */
export function LineChart({ labels, series, height = 240, format, area, marks, note, max }: { labels: string[]; series: Series[]; height?: number; format?(n: number): string; area?: boolean; marks?: { index: number; label: string }[]; note?(i: number): ReactNode; /** 纵轴至少到这个值 */ max?: number }) {
  const box = useRef<HTMLDivElement>(null), tip = useRef<HTMLDivElement>(null), id = useId()
  const [w, setW] = useState(0), [at, setAt] = useState<number | null>(null), [tx, setTx] = useState(0)
  useLayoutEffect(() => {
    const e = box.current!
    setW(e.clientWidth)
    const o = new ResizeObserver(() => setW(e.clientWidth))
    o.observe(e)
    return () => o.disconnect()
  }, [])
  const n = labels.length, all = series.flatMap((x) => x.values).filter((v): v is number => v !== null && Number.isFinite(v))
  const top = Math.max(max ?? 0, 0, ...all)
  const ys = ticks(top, height < 180 ? 3 : 4, all.every(Number.isInteger)), yMax = ys[ys.length - 1]
  const yText = ys.map((v) => (format ? format(v) : count(v)))
  // 汉字约 12px，其余约 7.5px
  const textW = (t: string) => [...t].reduce((a, c) => a + (c > '\u2e80' ? 12 : 7.5), 0)
  const L = Math.max(...yText.map(textW)) + 12, R = Math.max(14, Math.ceil(textW(labels.at(-1) ?? '') / 2) + 2), T = 10, B = 28
  const iw = Math.max(1, w - L - R), ih = height - T - B
  const X = (i: number) => L + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw), Y = (v: number) => T + ih - (v / yMax) * ih
  /* 首尾的字往里靠，按 1.5 个字宽留空才不会和旁边挤在一起 */ const labelW = Math.max(30, ...labels.map(textW)) * 1.5 + 10, xs = pickLabels(n, Math.floor(iw / labelW) + 1)
  const cur = at !== null && at < n ? at : null
  useLayoutEffect(() => {
    if (cur === null || !tip.current) return
    const tw = tip.current.offsetWidth, x = X(cur)
    setTx(x + 14 + tw > w ? Math.max(0, x - 14 - tw) : x + 14)
  }, [cur, w, n, L])
  /** 连续的有值段 */
  const runs = (v: (number | null)[]) => { const out: number[][] = []; let r: number[] = []; v.forEach((q, i) => { if (q === null || !Number.isFinite(q)) { if (r.length) out.push(r); r = [] } else r.push(i) }); if (r.length) out.push(r); return out }
  const say = (v: number | null) => (v === null ? '还没出' : (format ?? full)(v))
  const empty = !n || !all.length
  return <div className={s.root}>
    {series.length > 1 && <div className={s.legend}>{series.map((x, i) => <span key={x.name}><i className={s.key} data-dashed={dash(x, i)} style={{ '--k': colorOf(x, i) } as CSSProperties} />{x.name}</span>)}</div>}
    <div className={s.plot} ref={box} style={{ height }}>
      {w > 0 && <svg className={s.svg} height={height} viewBox={`0 0 ${w} ${height}`} role="img" tabIndex={empty ? -1 : 0} aria-label={`${series.map((x) => x.name).join('、')}，${labels[0] ?? ''} 到 ${labels[n - 1] ?? ''}，左右键读数`} aria-describedby={id}
        onPointerMove={(e) => { if (empty) return; const r = e.currentTarget.getBoundingClientRect(), k = w / r.width; setAt(n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round((((e.clientX - r.x) * k - L) / iw) * (n - 1))))) }}
        onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}
        onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setAt(n - 1) }}
        onKeyDown={(e) => {
          const go = { ArrowLeft: Math.max(0, (cur ?? n) - 1), ArrowRight: Math.min(n - 1, (cur ?? -1) + 1), Home: 0, End: n - 1 }[e.key]
          if (go !== undefined && !empty && !e.altKey) { e.preventDefault(); setAt(go) } else if (e.key === 'Escape' && cur !== null) { e.stopPropagation(); setAt(null) }
        }}>
        {!empty && ys.map((v, i) => <g key={v}><line className={i ? s.grid : s.base} x1={L} x2={w - R} y1={Math.round(Y(v))} y2={Math.round(Y(v))} /><text x={L - 10} y={Y(v) + 4} textAnchor="end">{yText[i]}</text></g>)}
        {!empty && xs.map((i) => <text key={i} x={X(i)} y={height - 6} textAnchor={n > 1 && i === 0 && textW(labels[0]) / 2 > L ? 'start' : 'middle'}>{labels[i]}</text>)}
        {!empty && marks?.map((m) => <path key={m.index} className={s.mark} d={`M${X(m.index)} ${T + ih - 1}l-4 7h8z`}><title>{m.label}</title></path>)}
        {cur !== null && <line className={s.cross} x1={Math.round(X(cur))} x2={Math.round(X(cur))} y1={T} y2={T + ih} />}
        {series.map((x, i) => ({ x, i })).reverse().map(({ x, i }) => { const c = colorOf(x, i), rs = runs(x.values), last = rs.at(-1)?.at(-1); return <g key={x.name}>
          {rs.map((r) => { const d = r.map((k, j) => `${j ? 'L' : 'M'}${X(k).toFixed(1)} ${Y(x.values[k]!).toFixed(1)}`).join(''); return r.length === 1 ? <circle key={r[0]} className={s.dot} cx={X(r[0])} cy={Y(x.values[r[0]]!)} r={5} fill={c} /> : <g key={r[0]}>
            {area && !x.dashed && i === 0 && <path d={`${d}L${X(r[r.length - 1]).toFixed(1)} ${Y(0)}L${X(r[0]).toFixed(1)} ${Y(0)}Z`} fill={c} opacity={0.1} />}
            <path className={s.line} data-dashed={dash(x, i)} d={d} stroke={c} /></g> })}
          {!x.dashed && cur === null && last !== undefined && <circle className={s.dot} cx={X(last)} cy={Y(x.values[last]!)} r={5} fill={c} />}
          {cur !== null && x.values[cur] !== null && x.values[cur] !== undefined && <circle className={s.dot} cx={X(cur)} cy={Y(x.values[cur]!)} r={5} fill={c} />}
        </g> })}
      </svg>}
      {empty && <div className={s.note}>这段时间的数据还没出</div>}
      {cur !== null && !empty && <div ref={tip} className={s.tip} style={{ transform: `translate(${tx}px, 0)` }} aria-hidden>
        <h5 className="num">{labels[cur]}</h5>
        {series.map((x, i) => <p key={x.name}><i className={s.key} data-dashed={dash(x, i)} style={{ '--k': colorOf(x, i) } as CSSProperties} /><b className="num">{say(x.values[cur] ?? null)}</b>{series.length > 1 && x.name}</p>)}
        {marks?.filter((m) => m.index === cur).map((m) => <p key={m.label}><span className="clamp1">{m.label}</span></p>)}
        {note?.(cur)}
      </div>}
      <span id={id} className={s.sr} aria-live="polite">{cur !== null && !empty ? `${labels[cur]}：${series.map((x) => `${x.name} ${say(x.values[cur] ?? null)}`).join('，')}` : ''}</span>
    </div>
  </div>
}

/** 横向条形排行。max 是条形满格对应的值，默认取最大一行；hint 是数值后的小字 */
export function BarList({ rows, format = full, max }: { rows: { label: string; value: number; hint?: string }[]; format?(n: number): string; max?: number }) {
  const top = max ?? Math.max(0, ...rows.map((r) => r.value))
  if (!rows.length) return <div className={s.none}>还没出</div>
  return <ol className={`${s.root} ${s.bars}`}>{rows.map((r, i) => <li key={r.label + i}><span className={`${s.blabel} clamp1`} title={r.label}>{r.label}</span><span className={s.track} aria-hidden>{r.value > 0 && <i style={{ width: `${Math.min(100, (r.value / top) * 100)}%` }} />}</span><span className={`${s.bval} num`}>{format(r.value)}{r.hint && <small>{r.hint}</small>}</span></li>)}</ol>
}

const pct = (x: number) => (x > 0 && x < 0.001 ? '<0.1%' : (x * 100).toFixed(x < 0.1 && x > 0 ? 1 : 0) + '%')
/** 占比：一条分段横条加图例（代替饼图）。颜色跟着传入顺序走，为 0 的不显示 */
export function ShareBar({ parts, format = full }: { parts: { label: string; value: number }[]; format?(n: number): string }) {
  const sum = parts.reduce((a, p) => a + Math.max(0, p.value), 0)
  if (!sum) return <div className={s.none}>还没出</div>
  const list = parts.map((p, i) => ({ ...p, c: i < COLORS.length ? COLORS[i] : 'var(--text-3)' })).filter((p) => p.value > 0)
  return <div className={s.root}>
    <div className={s.share} aria-hidden>{list.map((p) => <i key={p.label} title={`${p.label} ${pct(p.value / sum)}`} style={{ flex: `${p.value} 0 0`, background: p.c }} />)}</div>
    <ul className={s.parts}>{list.map((p) => <li key={p.label}><span style={{ '--k': p.c } as CSSProperties}><span className="clamp1">{p.label}</span></span><small className="num">{format(p.value)}</small><b className="num">{pct(p.value / sum)}</b></li>)}</ul>
  </div>
}

/** 迷你趋势线 */
export function Sparkline({ values, width = 96, height = 28 }: { values: number[]; width?: number; height?: number }) {
  if (!values.length) return null
  const lo = Math.min(0, ...values), hi = Math.max(...values), k = hi - lo || 1, p = 4
  const X = (i: number) => (values.length === 1 ? width / 2 : p + (i / (values.length - 1)) * (width - p * 2)), Y = (v: number) => height - p - ((v - lo) / k) * (height - p * 2)
  const last = values.length - 1
  return <span className={s.root} style={{ display: 'inline-block', width, height }} aria-hidden><svg width={width} height={height} style={{ display: 'block' }}>{last > 0 && <path className={s.line} d={values.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join('')} stroke="var(--c1)" style={{ strokeWidth: 1.5 }} />}<circle cx={X(last)} cy={Y(values[last])} r={3} fill="var(--c1)" /></svg></span>
}
export default () => null
