// 驱动运行中的客户端。node scripts/cdp.mjs --port 19500 <步骤...>
//   eval:<js>  go:<路由名>[:JSON参数]  shot:<文件.jpg>[@缩放]  wait:<毫秒>  click:<css>  text:<css>  size:<宽>x<高>[@缩放比]  key:<键>  stop
import fs from 'node:fs'
import path from 'node:path'
const a = process.argv.slice(2); const pi = a.indexOf('--port'); const port = pi >= 0 ? a.splice(pi, 2)[1] : '19500'
const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const wi = a.indexOf('--page'); const which = wi >= 0 ? a.splice(wi, 2)[1] : 'main' // --page player 操作播放窗口
const page = l.find((x) => x.type === 'page' && !x.url.startsWith('devtools') && x.url.includes('window=player') === (which === 'player'))
if (!page) { console.error('没有这个窗口：' + which); process.exit(1) }
 const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r)); let id = 0; const m = new Map(); const errs = []
ws.onmessage = (e) => { const d = JSON.parse(e.data); if (d.id) return m.get(d.id)?.(d); if (d.method === 'Runtime.exceptionThrown') errs.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text); if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errs.push(d.params.args.map((x) => x.value ?? x.description).join(' ')) }
const c = (method, params = {}) => new Promise((r, j) => { const i = ++id; const t = setTimeout(() => j(Error('timeout ' + method)), 60000); m.set(i, (d) => { clearTimeout(t); d.error ? j(Error(d.error.message)) : r(d.result) }); ws.send(JSON.stringify({ id: i, method, params })) })
await c('Runtime.enable'); await c('Emulation.setFocusEmulationEnabled', { enabled: true })
const ev = async (x) => { const r = await c('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? 'eval'); return r.result.value }
const sleep = (n) => new Promise((r) => setTimeout(r, n))
try { for (const s of a) { const k = s.split(':', 1)[0], v = s.slice(k.length + 1)
  if (k === 'eval') console.log(JSON.stringify(await ev(v), null, 1))
  else if (k === 'go') { const [n] = v.split(':', 1); const p = v.slice(n.length + 1); for (let i = 0; i < 60 && !(await ev('!!window.__nav')); i++) await sleep(150); await ev(`window.__nav.go(${JSON.stringify(n)}, ${p || '{}'})`); await sleep(1800) }
  else if (k === 'wait') await sleep(+v)
  else if (k === 'click') console.log('click', v, await ev(`(()=>{const e=document.querySelector(${JSON.stringify(v)});if(!e)return false;const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`).then(async (p) => { if (!p) return '未找到'; for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await c('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 }); await sleep(500); return 'ok' }))
  else if (k === 'text') console.log(await ev(`[...document.querySelectorAll(${JSON.stringify(v)})].slice(0,40).map(e=>e.innerText).join("\\n---\\n")`))
  else if (k === 'size') { const [wh, d] = v.split('@'), [w, h] = wh.split('x').map(Number); await c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: +(d ?? 1), mobile: false }) }
  else if (k === 'key') { for (const type of ['keyDown', 'keyUp']) await c('Input.dispatchKeyEvent', { type, key: v, code: v.length === 1 ? 'Key' + v.toUpperCase() : v, ...(v.length === 1 && type === 'keyDown' ? { text: v } : {}) }) }
  else if (k === 'shot') { const [f, z] = v.split('@'); const [w, h] = await ev('[innerWidth,innerHeight]'); const r = await c('Page.captureScreenshot', { format: 'jpeg', quality: 80, clip: { x: 0, y: 0, width: w, height: h, scale: +(z || 0.7) } }); fs.mkdirSync(path.dirname(path.resolve(f)), { recursive: true }); fs.writeFileSync(f, Buffer.from(r.data, 'base64')); console.log('shot', f, w + 'x' + h) }
  else if (k === 'stop') { const pf = new URL(`../.profiles/p${port}/pid`, import.meta.url); const pid = fs.existsSync(pf) ? +fs.readFileSync(pf, 'utf8') : 0; await Promise.race([c('Browser.close').catch(() => {}), sleep(1500)]); const up = () => { try { process.kill(pid, 0); return true } catch { return false } }; for (let i = 0; pid && up(); i++) { if (i === 40) { process.kill(pid); break } await sleep(150) } break }
} } catch (e) { console.error('ERR', e.message); process.exitCode = 1 }
if (errs.length) console.log('页面错误:\n' + [...new Set(errs)].slice(0, 12).join('\n'))
ws.close()
process.exit() // 窗口关掉后，没等到回应的命令还挂着 60 秒计时器，不退会白等
