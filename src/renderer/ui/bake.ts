/** 飞行镜片的折射提前画好，飞的时候只翻帧（用户 2027-01-02 提的做法：完整效果先渲染，轻薄本只负责播放）。
 *  1. 鼠标移到选项上时，把“每项都选中”的拷贝画成一张底图（snap）；
 *  2. 切换那一刻轨迹已经算好，用 WebGL 把每一帧的放大、边缘拉长、彩边一次画进一张长图（bake），几毫秒；
 *  3. 播放是合成线程挪这张长图，不再有滤镜，也不占主线程。
 *  把界面元素画进画布用的是 Chromium 的 HTML-in-Canvas（drawElementImage），在 main.ts 的 PREFS 里打开；没有它就没有折射，其余照常。 */
export interface Shot { /** 镜片中心在容器里的位置 */ x: number; y: number; sx: number; sy: number; up: number }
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
/** 照真机录屏量的（docs/UI-语言.md 第 6 节）：
 *  - 离边 s 处往里 D 取样，D 从边上平滑降到 0，贴边那一小段是平的。斜率接近 -1，所以越靠边拉得越长，最后成丝，但不翻转；
 *  - 彩边不是往外错开，是沿着边错开：红、蓝各往一头走。 错开的地方露出的是底色 K 的那一份颜色，所以黑字白字都有彩边。 */
const FS = `precision highp float; varying vec2 v; uniform sampler2D t; uniform vec2 C, H, T; uniform vec3 K; uniform float R, B, A, M, S;
vec4 at(vec2 o, float k){ vec2 u = (C + o * k) / T; return texture2D(t, u) * step(0., u.x) * step(u.x, 1.) * step(0., u.y) * step(u.y, 1.); }
void main(){
  vec2 q = v * H, a = abs(q) - (H - R), m = max(a, 0.); float l = length(m), deep = R - (min(max(a.x, a.y), 0.) + l);
  vec2 n = l > 0. ? m / l : (a.x > a.y ? vec2(1., 0.) : vec2(0., 1.));
  float s = clamp(1. - max(deep - B * .12, 0.) / (B * .88), 0., 1.); n *= sign(q); vec2 d = -n * s * s * A, e = vec2(n.y, n.x) * s * s * A * S;
  vec4 r = at(q + d + e, M), g = at(q + d, M), b = at(q + d - e, M);
  float w = max(r.a, max(g.a, b.a)); gl_FragColor = vec4(vec3(r.r, g.g, b.b) + (w - vec3(r.a, g.a, b.a)) * K, w);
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
  for (const u of ['C', 'H', 'T', 'R', 'B', 'A', 'M', 'S', 'K']) loc[u] = g.getUniformLocation(prog, u)
  g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
  g.bindTexture(g.TEXTURE_2D, g.createTexture()); for (const [k, x] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, x)
  return g
}
/** 先把显卡程序备好，第一次切换就不会多等 */
export const warm = () => { if (canBake) start() }

export interface Look { /** 镜片静止时的宽高、圆角 */ w: number; h: number; r: number; /** 中间放大多少 */ zoom: number; /** 边上往里取多远（占棱宽的几成，超过 .44 会翻转），棱宽占短边几成，彩边错开多少（占往里取的几成） */ pull: number; rim: number; split: number; /** 镜片的底色，0–255 */ base: number[] }
/** 每个 Shot 一格，从上往下排。返回的画布高度是 格数×h（CSS 像素） */
export function bake(strip: Strip, shots: Shot[], o: Look): HTMLCanvasElement | undefined {
  const g = start(); if (!g) return
  // 正好比屏幕细一倍：和底图一比一，缩回屏幕时四个点合一个，落地前的字才和静止时一样实。上限是显卡的贴图高度和约 24MB
  const N = shots.length, k = Math.min(devicePixelRatio * FINE, 16000 / (o.h * N), Math.sqrt(6e6 / (o.w * o.h * N))), cw = Math.ceil(o.w * k), ch = Math.ceil(o.h * k)
  g.canvas.width = cw; g.canvas.height = ch * shots.length
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, strip.bmp)
  g.uniform2f(loc.T, strip.w, strip.h); g.uniform1f(loc.S, o.split); g.uniform3f(loc.K, o.base[0] / 255, o.base[1] / 255, o.base[2] / 255)
  shots.forEach((f, i) => {
    const H = [o.w / 2 * f.sx, o.h / 2 * f.sy], side = Math.min(H[0], H[1]) * 2, B = side * o.rim
    g.viewport(0, ch * (shots.length - 1 - i), cw, ch)
    // 算法线用的圆角不小于棱宽，不然四角的对角线上会折出硬线
    g.uniform2f(loc.C, f.x, f.y); g.uniform2f(loc.H, H[0], H[1]); g.uniform1f(loc.R, Math.min(side / 2, Math.max(o.r, B))); g.uniform1f(loc.B, B); g.uniform1f(loc.A, B * o.pull * f.up); g.uniform1f(loc.M, 1 / (1 + o.zoom * f.up))
    g.drawArrays(g.TRIANGLE_STRIP, 0, 4)
  })
  if (g.getError()) return
  const c = document.createElement('canvas'); c.width = cw; c.height = ch * shots.length; c.style.cssText = `width:${o.w}px;height:${o.h * shots.length}px`
  c.getContext('bitmaprenderer')!.transferFromImageBitmap((g.canvas as unknown as OffscreenCanvas).transferToImageBitmap()); return c
}
