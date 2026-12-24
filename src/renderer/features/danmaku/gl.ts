import { ATLAS, type Page } from './sprites'
const VS = `#version 300 es
layout(location=0) in vec4 a; layout(location=1) in vec4 b;
uniform vec2 view; out vec2 uv;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  uv = (b.xy + c * b.zw) / vec2(${ATLAS[0]}.0, ${ATLAS[1]}.0);
  vec2 p = (a.xy + c * a.zw) / view * 2.0 - 1.0;
  gl_Position = vec4(p.x, -p.y, 0, 1);
}`
const FS = `#version 300 es
precision mediump float;
uniform sampler2D tex; uniform float alpha; in vec2 uv; out vec4 o;
void main() { o = texture(tex, uv) * alpha; }`

/** 一次绘制调用画一整页图集里的所有弹幕 */
export function createPainter(gl: WebGL2RenderingContext) {
  const prog = gl.createProgram()!
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s); gl.deleteShader(s)
  }
  gl.linkProgram(prog); gl.useProgram(prog)
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1) }
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.clearColor(0, 0, 0, 0)
  const view = gl.getUniformLocation(prog, 'view'), alpha = gl.getUniformLocation(prog, 'alpha')
  return {
    begin(w: number, h: number, a: number) { gl.viewport(0, 0, w, h); gl.uniform2f(view, w, h); gl.uniform1f(alpha, a); gl.clear(gl.COLOR_BUFFER_BIT) },
    page(p: Page) {
      if (!p.n) return
      gl.bindTexture(gl.TEXTURE_2D, p.tex)
      gl.bufferData(gl.ARRAY_BUFFER, p.data, gl.STREAM_DRAW, 0, p.n * 8)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, p.n)
      p.n = 0
    },
  }
}
