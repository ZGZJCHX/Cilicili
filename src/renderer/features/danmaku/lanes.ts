/** 弹幕轨道分配。纯计算，不碰 DOM。长度单位由调用方统一（引擎里是物理像素），时间单位为秒。 */
export type Kind = 'scroll' | 'reverse' | 'top' | 'bottom'
export interface LaneConfig {
  width: number
  height: number
  laneH: number
  /** 可用高度占比 */
  area: number
  /** 同一轨道前后两条的最小间距 */
  gap: number
  /** 允许叠加的层数：1 = 完全不重叠，更多层之间错开半行 */
  layers: number
}
export interface Shape {
  kind: Kind
  birth: number
  w: number
  /** 占几行 */
  rows: number
  /** 滚动速度，固定弹幕忽略 */
  v: number
  /** 停留时长，滚动弹幕忽略 */
  hold: number
}
interface Last { birth: number; w: number; v: number; reverse: boolean }

/** b 跟在 a 后面进场：a 的尾巴已让出间距，且 b 在 a 离场前追不上 */
export function follows(a: Last, b: Last, width: number, gap: number) {
  const leave = a.birth + (width + a.w) / a.v
  if (b.birth >= leave) return true
  if (a.reverse !== b.reverse) return false
  return (b.birth - a.birth) * a.v >= a.w + gap && (leave - b.birth) * b.v <= width
}

export class Lanes {
  readonly count: number
  private scroll: (Last | undefined)[][] = []
  private top: number[][] = []
  private bottom: number[][] = []
  constructor(readonly c: LaneConfig) { this.count = Math.max(1, Math.floor(c.height * c.area / c.laneH)) }

  /** 返回占用区域顶边的 y；放不下返回 null。force 时挑最空的位置硬放。必须按 birth 从早到晚调用。 */
  place(s: Shape, force = false): number | null {
    const { laneH, layers, height, width } = this.c
    const rows = Math.min(s.rows, this.count)
    const fixed = s.kind === 'top' || s.kind === 'bottom'
    const me: Last = { birth: s.birth, w: s.w, v: s.v, reverse: s.kind === 'reverse' }
    const grid = s.kind === 'top' ? this.top : s.kind === 'bottom' ? this.bottom : this.scroll
    const put = (layer: number, i: number) => {
      const g = (grid[layer] ??= [])
      for (let k = i; k < i + rows; k++) g[k] = fixed ? s.birth + s.hold : me
      const off = i * laneH + (layer % 2 ? laneH / 2 : 0)
      return s.kind === 'bottom' ? height - off - rows * laneH : off
    }
    for (let l = 0; l < layers; l++) {
      const n = l % 2 ? Math.max(rows, this.count - 1) : this.count
      const g = (grid[l] ??= [])
      next: for (let i = 0; i + rows <= n; i++) {
        for (let k = i; k < i + rows; k++) {
          const a = g[k]
          if (a === undefined) continue
          if (fixed ? (a as number) > s.birth : !follows(a as Last, me, width, this.c.gap)) { i = k; continue next }
        }
        return put(l, i)
      }
    }
    if (!force) return null
    let best = 0, score = Infinity
    for (let i = 0; i + rows <= this.count; i++) {
      let worst = -Infinity
      for (let k = i; k < i + rows; k++) {
        const a = grid[0][k]
        worst = Math.max(worst, a === undefined ? -Infinity : fixed ? (a as number) : (a as Last).birth + (a as Last).w / (a as Last).v)
      }
      if (worst < score) { score = worst; best = i }
    }
    return put(0, best)
  }
}
