/**
 * 给 agent 用的本机入口：命名管道，一行一个 JSON。真正的 MCP 协议在 src/mcp/server.ts。
 * 只提供 OPS 里这几个固定操作，全是读取，没有“随便发个请求”的口子；登录凭据不会出这个进程。
 * 用命名管道而不是网络端口：网页访问不到，系统默认也只让本用户（和管理员）写入。
 */
import { app } from 'electron'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { apiData } from '../api'
import { BRIDGE, appWindows, log } from '../context'
import { vipHint, type Ctx, type Out } from './base'
import { comments, subtitles, videos } from './read'
import { download } from './download'
import { chat, chats, myComments, notices, overview } from './inbox'

const OPS: Record<string, (c: Ctx, a: any) => Promise<Out>> = { videos, subtitles, comments, download, overview, chats, chat, notices, myComments }
export const PIPE = process.env.BILI_PIPE ?? `\\\\.\\pipe\\bilineo-agent${BRIDGE ? '-test' : ''}`
interface Task { id: string; op: string; state: 'running' | 'done' | 'failed'; progress: string; text: string; at: number; ctl: AbortController; end: Promise<void> }
const tasks = new Map<string, Task>()
let seq = 0, last = Date.now()
export const agentBusy = () => [...tasks.values()].some((t) => t.state === 'running')

/** 所有任务共用的节流：两次请求至少隔这么久。翻几百页评论时不设限会被 B 站拦，用户自己也跟着用不了 */
const GAP = 350
let slot = 0
const paced = async () => { const at = Math.max(Date.now(), slot); slot = at + GAP; if (at > Date.now()) await new Promise((r) => setTimeout(r, at - Date.now())) }

const BIG = 30000
/** 太长就分段给，在整行处断开 */
export function slice(text: string, from: number, id: string): string {
  if (from >= text.length && from) return '（没有更多了）'
  if (text.length - from <= BIG) return text.slice(from)
  const cut = text.lastIndexOf('\n', from + BIG), end = cut > from + BIG / 2 ? cut + 1 : from + BIG
  return `${text.slice(from, end)}\n\n（内容太长，这里是第 ${from}～${end} 字，共 ${text.length} 字。接着看用 task(id="${id}", offset=${end})；整份存成文件更省事的话，重新调用时带上保存路径）`
}
function save(file: string, o: Out): string {
  if (!path.isAbsolute(file)) throw new Error('save_to 要写完整路径')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const e = path.extname(file), stem = file.slice(0, file.length - e.length)
  for (let k = 2; fs.existsSync(file); k++) file = `${stem} (${k})${e}` // 不覆盖已有的文件
  fs.writeFileSync(file, e.toLowerCase() === '.json' ? JSON.stringify(o.data, null, 1) : o.text)
  return `已存到 ${file}。\n${o.text.split('\n').slice(0, 12).join('\n').slice(0, 1200)}\n…`
}
function start(op: string, args: any): Task {
  const f = OPS[op]
  if (!f) throw new Error('没有这个操作：' + op)
  const ctl = new AbortController(), t: Task = { id: `t${++seq}`, op, state: 'running', progress: '开始', text: '', at: Date.now(), ctl, end: Promise.resolve() }
  const c: Ctx = { api: async (url, params, o) => { await paced(); ctl.signal.throwIfAborted(); return apiData({ url, params, wbi: o?.wbi, referer: o?.referer, timeout: o?.timeout }) }, progress: (s) => { t.progress = s }, signal: ctl.signal, log: (...a) => log('[agent]', ...a) }
  t.end = (async () => {
    try { const o = await f(c, args ?? {}); t.text = args?.save_to ? save(args.save_to, o) : o.text; t.state = 'done' }
    catch (e) { t.text = ctl.signal.aborted ? (e as Error).message : vipHint(e); t.state = 'failed'; if (!ctl.signal.aborted) log('[agent]', op, e as Error) }
    last = t.at = Date.now()
  })()
  tasks.set(t.id, t)
  // 只留最近 30 个做完的
  const old = [...tasks.values()].filter((x) => x.state !== 'running')
  for (const x of old.slice(0, Math.max(0, old.length - 30))) tasks.delete(x.id)
  return t
}
async function reply(t: Task, wait: number, offset = 0) {
  let timer: NodeJS.Timeout | undefined
  if (t.state === 'running') await Promise.race([t.end, new Promise((r) => { timer = setTimeout(r, wait) })])
  clearTimeout(timer)
  if (t.state === 'running') return { ok: true, text: `还在进行：${t.progress}\n任务 ${t.id}。用 task(id="${t.id}") 继续等结果，task(id="${t.id}", cancel=true) 取消。` }
  return { ok: t.state === 'done', text: slice(t.text, offset, t.id) }
}
async function handle(q: any) {
  const wait = Math.min(50000, Math.max(0, Number(q.wait ?? 40000)))
  if (q.op === 'ping') return { ok: true, text: app.getVersion() }
  if (q.op !== 'task') return reply(start(q.op, q.args), wait)
  const a = q.args ?? {}
  if (!a.id) return { ok: true, text: [...tasks.values()].map((t) => `${t.id} ${t.op} ${{ running: '进行中', done: '完成', failed: '失败' }[t.state]} ${t.state === 'running' ? t.progress : ''}`).join('\n') || '没有任务' }
  const t = tasks.get(a.id)
  if (!t) return { ok: false, text: `没有任务 ${a.id}，可能 Cilicili 重启过` }
  if (a.cancel) { if (t.state === 'running') { t.ctl.abort(); await t.end } return { ok: true, text: t.state === 'done' ? '已经做完了，没有可取消的' : t.text } }
  return reply(t, wait, Number(a.offset ?? 0))
}
export function startAgent() {
  const s = net.createServer((k) => {
    let buf = ''
    k.setEncoding('utf8'); k.on('error', () => {})
    k.on('data', (d) => {
      buf += d
      if (buf.length > 2_000_000) return void k.destroy()
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1); last = Date.now()
        let q: any
        try { q = JSON.parse(line) } catch { continue }
        void handle(q).catch((e) => ({ ok: false, text: String(e?.message ?? e) })).then((r) => { last = Date.now(); if (!k.destroyed) k.write(JSON.stringify({ id: q.id, ...r }) + '\n') })
      }
    })
  })
  s.on('error', (e) => log('agent pipe', e))
  s.listen(PIPE)
  // 没有窗口、10 分钟没人用：自己退出，不白占内存
  setInterval(() => { if (!appWindows().length && !agentBusy() && Date.now() - last > 10 * 60e3) app.quit() }, 60e3).unref()
}
