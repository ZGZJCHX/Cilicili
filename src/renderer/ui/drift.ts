/** 镜片飞行时怎么变形：跟着加速度走。起步时顺着方向拉长、横着收窄；刹车时反过来，顺着压扁、横着鼓出，再弹回来。
 *  公式和参数出自 Glass HQ liquid-glass 的 motion/flex.ts（Drift）和 motion/spring.ts（soft），改成一次算完整段轨迹。
 *  比原来的幅度大：拉长上限 1.15 → 1.3、鼓得更快（用户嫌弱，2027-01-02）；压扁下限 .75 → .87、刹车时少往前冲，否则图标会从后面露出来。
 *  https://github.com/Glass-HQ/liquid-glass
 *
 *  MIT License. Copyright (c) 2026 Glass HQ
 *  Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal
 *  in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 *  copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *  The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
 *  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 *  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 *  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE. */
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const soft = (v: number, lo: number, hi: number) => { const give = (hi - lo) / 3; return v < lo ? lo + give * Math.tanh(.55 * (v - lo) / give) : v > hi ? hi + give * Math.tanh(.55 * (v - hi) / give) : v }
export const HZ = 240
export interface Step { /** 走了几成，0 起点 1 终点 */ p: number; /** 顺着方向、横着方向各缩放多少 */ main: number; side: number; /** 中心额外往前多少像素：前沿不动，尾巴拖在后面再追上 */ drift: number; /** 鼓起多少 */ up: number }
/** dist 走多远；lng、wid 是鼓起以后顺着、横着的尺寸；v0 是中途换目标时带着的速度（每秒几个全程） */
export function path(dist: number, lng: number, wid: number, v0 = 0) {
  // 位置：response .39、阻尼比 .85，约 .2s 走完九成；鼓起：response .18（原来 .25）、临界阻尼
  // 走得远就慢一点、起步也缓一点，不然三四帧就到了，只看得见最后那下回弹（用户 2027-01-02）：120px 以内照旧，600px 以上 response .52、起步缓 50ms
  const far = Math.min(1, Math.max(0, (dist - 120) / 480)), W = 2 * Math.PI / mix(.39, .52, far), lead = .001 + .05 * far, U = 2 * Math.PI / .18, dt = 1 / HZ, pos: [number, number][] = [], out: Step[] = []
  const t = Math.min(1, Math.max(0, (Math.min(lng, wid) - 37) / 33)), strength = mix(2000, 2500, t), most = mix(10, 100, t), w = 2 * Math.PI / mix(.444, .5, t), z = mix(.56, .8, t)
  const lim = (size: number, cap = most) => [Math.max(mix(.9, .87, t), 1 - cap / size), Math.min(mix(1.1, 1.3, t), 1 + cap / size)] as const
  // 很宽的列表行横着最多变 12px，否则会左右甩出去一大截
  const [l0, l1] = lim(lng), [s0, s1] = lim(wid, wid > 120 ? 12 : most)
  let g = v0 ? 1 : 0, p = 0, v = v0, up = 0, uv = 0, at = 0, vel = v0 * dist, acc = 0
  const goal = [1, 1, 0], x = [1, 1, 0], xv = [0, 0, 0]
  for (let i = 0; i < HZ * .95; i++) {
    pos.push([p, v]); out.push({ p, main: x[0], side: x[1], drift: x[2], up })
    g += (1 - g) * Math.min(1, dt / lead); v += (W * W * (g - p) - 1.7 * W * v) * dt; p += v * dt
    // 至少鼓着 .2s，离终点 8px 以内才落
    const high = i < HZ * .2 || Math.abs(1 - p) * dist > 8; uv += (U * U * ((high ? 1 : 0) - up) - 2 * U * uv) * dt; up += uv * dt
    if (i % 2) { // 每 1/120 秒取一次样，位置、速度、加速度各平滑三成
      const was = at, old = vel; at = mix(at, p * dist, .3); vel = mix(vel, (at - was) * 120, .3); acc = mix(acc, (Math.abs(vel) - Math.abs(old)) * 120, .3)
      const a = acc / strength, m = soft(1 + a * (l1 - 1), l0, l1); goal[0] = m; goal[1] = soft(1 + a * (s0 - 1), s0, s1); goal[2] = (1 - m) * lng / (m > 1 ? 2 : 5)
      // 走得远时尾巴还会被拖住：速度越快拉得越长，前沿不动，中心往后让一半；同时收窄一点
      const drag = Math.min(.65 * lng, Math.abs(vel) * .024 * far) / lng; goal[0] += drag; goal[1] -= drag * .12; goal[2] -= drag * lng / 2
    }
    for (let k = 0; k < 3; k++) { xv[k] += (w * w * (goal[k] - x[k]) - 2 * z * w * xv[k]) * dt; x[k] += xv[k] * dt }
    if (i > HZ * .3 && Math.abs(1 - p) < .002 && Math.abs(v) < .03 && up < .015 && Math.abs(x[0] - 1) * lng < .4 && Math.abs(x[1] - 1) * wid < .4 && Math.abs(x[2]) < .3) break
  }
  return { pos, out }
}
