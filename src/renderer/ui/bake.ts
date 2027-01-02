/** 飞行镜片的折射提前画好，飞的时候只翻帧（用户 2027-01-02 提的做法：完整效果先渲染，轻薄本只负责播放）。
 *  1. 鼠标移到选项上时，把“每项都选中”的拷贝画成一张底图（snap）；
 *  2. 切换那一刻轨迹已经算好，用 WebGL 把每一帧的放大、边缘拉长、彩边一次画进一张长图（bake），几毫秒；
 *  3. 播放是合成线程挪这张长图，不再有滤镜，也不占主线程。
 *  把界面元素画进画布用的是 Chromium 的 HTML-in-Canvas（drawElementImage），在 main.ts 的 PREFS 里打开；没有它就没有折射，其余照常。 */
export interface Shot { /** 镜片中心在容器里的位置、宽高、圆角 */ x: number; y: number; w: number; h: number; r: number; /** 鼓起多少，0 平 1 满 */ up: number; /** 最上面的底色，0–1，已乘透明度 */ base: number[]; /** 从上到下再加多少（静止的块是上亮下暗的渐变） */ fall: number[] }
export interface Strip { bmp: HTMLCanvasElement; w: number; h: number }
type Ctx = CanvasRenderingContext2D & { drawElementImage?(e: Element, x: number, y: number): unknown }
export const canBake = 'drawElementImage' in CanvasRenderingContext2D.prototype
/** 底图比屏幕细一倍，镜片放大、拉长后字还是清楚的 */
const FINE = 2

/** node 是已经排好样式的拷贝，宽高 w×h。图片要先解码好，不然是空的 */
export async function snap(node: HTMLElement, w: number, h: number, place: () => void): Promise<Strip | undefined> {
  const c = document.createElement('canvas') as HTMLCanvasElement & { onpaint: (() => void) | null }, k = Math.min(devicePixelRatio * FINE, 8192 / h, 8192 / w)
  c.width = Math.ceil(w * k); c.height = Math.ceil(h * k); c.setAttribute('layoutsubtree', ''); c.ariaHidden = 'true'; c.inert = true
  c.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;z-index:-1;clip-path:inset(100%);pointer-events:none` // 全透明或挪出屏幕，内核就不画里面的东西
  const painted = () => new Promise<void>((ok) => { c.onpaint = () => ok(); setTimeout(ok, 120) })
  const first = painted(); c.append(node); document.body.append(c); place()
  try {
    await first
    // 头像没解码完就画会是个空圆：等齐了再画，这之前切换就先用平的那份
    const imgs = [...node.querySelectorAll('img')]
    if (imgs.length) { await Promise.race([Promise.all(imgs.map((e) => e.decode().catch(() => {}))), new Promise((ok) => setTimeout(ok, 3000))]); const again = painted(); node.style.outline = '0 solid'; await again }
    const g = c.getContext('2d') as Ctx; g.drawElementImage!(node, 0, 0) // 它自己会按画布像素与 CSS 尺寸之比放大
    return { bmp: c, w, h }
  } catch { return undefined } finally { node.remove(); c.remove() }
}

const VS = `attribute vec2 p; varying vec2 v; void main(){ v = p; gl_Position = vec4(p.x, -p.y, 0., 1.); }`
/** 整片镜片都在这里画：形状、底色、折射、边、投影。照真机录屏（docs/UI-语言.md 第 6 节）：
 *  - 离边 s 处往里取样，越靠边拉得越长，最边上翻过来一点，所以压在边上的字会卷起来；
 *  - 彩边沿着边错开：红、蓝各往一头走。错开的地方露出的是底色那一份颜色，所以黑字白字都有彩边；
 *  - 边从外到里：淡黑线、亮边、柔光。E 是边的强弱，无色的块静止时边很淡。
 *  C 中心 H 半宽半高 T 底图大小 O 这一格的半宽半高 R 圆角 B 棱宽 A 取多远 M 缩小倍数 S 彩边 P 顶上的底色（已乘透明度） F 到底下再加多少 I 字变成的颜色（a 是变多少） E 边 D 投影 L 投影和外圈黑线的轻重 U 屏幕像素大小 */
const FS = `precision highp float; varying vec2 v; uniform sampler2D t; uniform vec2 C, H, T, O; uniform vec4 P, F, I; uniform float R, B, A, M, S, E, D, U, L;
vec4 at(vec2 o, float k){ vec2 u = (C + o * k) / T; vec4 c = texture2D(t, u) * step(0., u.x) * step(u.x, 1.) * step(0., u.y) * step(u.y, 1.); float w = smoothstep(.86, .97, min(c.r, min(c.g, c.b)) / max(c.a, .01)) * I.a; return vec4(mix(c.rgb, I.rgb * c.a, w), c.a); }
float box(vec2 q){ vec2 a = abs(q) - (H - R); return length(max(a, 0.)) + min(max(a.x, a.y), 0.) - R; }
void main(){
  vec2 q = v * O, a = abs(q) - (H - R), m = max(a, 0.); float l = length(m), deep = -box(q);
  vec2 n = (l > 0. ? m / l : (a.x > a.y ? vec2(1., 0.) : vec2(0., 1.))) * sign(q);
  float s = clamp(1. - deep / B, 0., 1.); vec2 d = -n * s * s * A, e = vec2(-n.y, n.x) * s * s * A * S;
  vec4 r = at(q + d + e, M), g = at(q + d, M), b = at(q + d - e, M);
  vec4 f = P + F * clamp(q.y / H.y * .5 + .5, 0., 1.);
  vec3 c = vec3(r.r, g.g, b.b) + (1. - vec3(r.a, g.a, b.a)) * f.rgb; float w = f.a + (1. - f.a) * max(r.a, max(g.a, b.a));
  // 边的亮度只看朝向：左上主光、右下补光，和 tokens.css 的 --rim 同一条规则
  float hi = E * (smoothstep(-.3, .3, deep) * smoothstep(1.5, .5, deep) * abs(dot(n, vec2(.7071))) * .95 + smoothstep(6.5, .5, deep) * .1);
  w = w + (1. - w) * hi; c = c + (w - c) * hi;
  float in_ = clamp(deep / U + .5, 0., 1.), out_ = box(q), sh = D * exp(-max(box(q - vec2(0., 4.)), 0.) / 6.) * .8 * smoothstep(1., .82, max(abs(v.x), abs(v.y))) + E * .24 * L * smoothstep(.9, .1, out_);
  gl_FragColor = vec4(c, w) * in_ + vec4(0., 0., 0., sh) * (1. - in_);
}`
let gl: WebGLRenderingContext | null = null, prog: WebGLProgram
const loc: Record<string, WebGLUniformLocation | null> = {}
function start() {
  if (gl && !gl.isContextLost()) return gl
  gl = new OffscreenCanvas(1, 1).getContext('webgl', { antialias: false, depth: false, powerPreference: 'low-power' }) as WebGLRenderingContext | null
  if (!gl) return null
  const g = gl, sh = (k: number, src: string) => { const x = g.createShader(k)!; g.shaderSource(x, src); g.compileShader(x); return x }
  prog = g.createProgram()!; g.attachShader(prog, sh(g.VERTEX_SHADER, VS)); g.attachShader(prog, sh(g.FRAGMENT_SHADER, FS)); g.bindAttribLocation(prog, 0, 'p'); g.linkProgram(prog)
  if (!g.getProgramParameter(prog, g.LINK_STATUS)) { console.error('镜片着色器', g.getShaderInfoLog(g.getAttachedShaders(prog)![1]), g.getProgramInfoLog(prog)); gl = null; return null }
  g.useProgram(prog); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW); g.enableVertexAttribArray(0)
  for (const u of ['C', 'H', 'T', 'O', 'R', 'B', 'A', 'M', 'S', 'P', 'F', 'I', 'E', 'D', 'U', 'L']) loc[u] = g.getUniformLocation(prog, u)
  g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
  g.bindTexture(g.TEXTURE_2D, g.createTexture()); for (const [k, x] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, x)
  return g
}
/** 先把显卡程序备好，第一次切换就不会多等 */
export const warm = () => { if (canBake) start() }

export interface Look { /** 一格的宽高：装得下最大的那一帧和投影 */ w: number; h: number; /** 中间放大多少 */ zoom: number; /** 边上往里取多远（占棱宽的几成），棱宽占短边几成，彩边错开多少（占往里取的几成） */ pull: number; rim: number; split: number; /** 透明的时候白字换成什么颜色（浅色主题里白字看不见），0–1 */ ink?: number[]; /** 静止时边有多明显 */ rest: number; /** 投影多重，深色 1 */ shade: number }
/** 每个 Shot 一格，从左到右、从上到下排。返回的画布按 CSS 像素定好了大小，cols 是一行几格 */
export function bake(strip: Strip, shots: Shot[], o: Look): { el: HTMLCanvasElement; cols: number } | undefined {
  const g = start(); if (!g) return
  // 比屏幕细一倍，落地前的字才和静止时一样实。上限约 24MB
  const N = shots.length, k = Math.min(devicePixelRatio * FINE, Math.sqrt(6e6 / (o.w * o.h * N))), cw = Math.ceil(o.w * k), ch = Math.ceil(o.h * k), cols = Math.max(1, Math.min(N, Math.floor(4096 / cw))), rows = Math.ceil(N / cols)
  g.canvas.width = cw * cols; g.canvas.height = ch * rows
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, strip.bmp)
  g.uniform2f(loc.T, strip.w, strip.h); g.uniform2f(loc.O, cw / k / 2, ch / k / 2); g.uniform1f(loc.S, o.split); g.uniform1f(loc.U, 1 / devicePixelRatio); g.uniform1f(loc.L, o.shade)
  shots.forEach((f, i) => {
    const side = Math.min(f.w, f.h), B = side * o.rim, ink = o.ink ?? [1, 1, 1]
    g.viewport(cw * (i % cols), ch * (rows - 1 - Math.floor(i / cols)), cw, ch)
    g.uniform2f(loc.C, f.x, f.y); g.uniform2f(loc.H, f.w / 2, f.h / 2); g.uniform1f(loc.R, Math.min(side / 2, f.r)); g.uniform1f(loc.B, B); g.uniform1f(loc.A, B * o.pull * f.up); g.uniform1f(loc.M, 1 / (1 + o.zoom * f.up))
    g.uniform4f(loc.P, f.base[0], f.base[1], f.base[2], f.base[3]); g.uniform4f(loc.F, f.fall[0], f.fall[1], f.fall[2], f.fall[3]); g.uniform4f(loc.I, ink[0], ink[1], ink[2], o.ink ? Math.min(1, Math.max(0, (f.up - .42) / .16)) : 0); g.uniform1f(loc.E, o.rest + (1 - o.rest) * f.up); g.uniform1f(loc.D, (o.rest * .16 + .2 * f.up) * o.shade)
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4)
  })
  if (g.getError()) return
  const c = document.createElement('canvas'); c.width = cw * cols; c.height = ch * rows; c.style.cssText = `width:${cw / k * cols}px;height:${ch / k * rows}px`
  c.getContext('bitmaprenderer')!.transferFromImageBitmap((g.canvas as unknown as OffscreenCanvas).transferToImageBitmap()); return { el: c, cols }
}
