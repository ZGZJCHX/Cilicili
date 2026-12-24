/** 仅开发用：把 GET 请求放到已登录的旧客户端页面里执行，拿真实数据而不接触登录凭据。 */
const PORT = 19391
let sock: Promise<WebSocket> | null = null
let seq = 0
const pending = new Map<number, (v: any) => void>()
function connect() {
  return (sock ??= (async () => {
    const pages: any[] = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
    const page = pages.find((p) => p.type === 'page' && /index\.html/.test(p.url))
    if (!page) throw new Error('旧客户端没有运行')
    const ws = new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
    ws.onmessage = (e) => { const d = JSON.parse(String(e.data)); pending.get(d.id)?.(d); pending.delete(d.id) }
    ws.onclose = () => { sock = null }
    return ws
  })().catch((e) => { sock = null; throw e }))
}
export async function bridgeGet(url: string, bytes: boolean): Promise<{ status: number; text?: string; bytes?: ArrayBuffer }> {
  const ws = await connect()
  const id = ++seq
  const expr = `fetch(${JSON.stringify(url)},{credentials:"include"}).then(async r=>{const b=new Uint8Array(await r.arrayBuffer());let s="";for(let i=0;i<b.length;i+=32768)s+=String.fromCharCode.apply(null,b.subarray(i,i+32768));return {s:r.status,b:btoa(s)}})`
  const d = await new Promise<any>((res, rej) => {
    const t = setTimeout(() => { pending.delete(id); rej(new Error('bridge timeout')) }, 20000)
    pending.set(id, (v) => { clearTimeout(t); res(v) })
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }))
  })
  const v = d.result?.result?.value
  if (!v) throw new Error('bridge: ' + JSON.stringify(d.result?.exceptionDetails?.exception?.description ?? d).slice(0, 200))
  const buf = Buffer.from(v.b, 'base64')
  return bytes ? { status: v.s, bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer } : { status: v.s, text: buf.toString('utf8') }
}
