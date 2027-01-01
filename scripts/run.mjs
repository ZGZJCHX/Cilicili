// 启动构建产物。node scripts/run.mjs --port 19500 [--out dist] [--profile 名字] [--live]
// 默认走只读桥（登录态数据来自旧客户端，写操作全部拦截）。--live 用自己的登录态且允许写操作，仅限用户本人使用。
import { execFileSync, spawn } from 'node:child_process'
import { build as esbuild } from 'esbuild'
import path from 'node:path'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import { electron, root } from './kernel.mjs'
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d }
const inUse = (p) => new Promise((r) => { const c = net.connect(+p, '127.0.0.1'); c.once('connect', () => { c.destroy(); r(true) }); c.once('error', () => r(false)) })
const want = arg('port', '19500')
if (await inUse(want)) { console.error(`端口 ${want} 已被占用（可能是别的代理，不要去关）。换一个端口再启动`); process.exit(1) }
// 保护用户的电脑：可提交内存（崩溃与否看它，不看空闲内存）余量不足 5 GB，或已有 8 个测试窗口时排队，最多等约 90 秒
const headroom = () => { try { return +execFileSync('powershell', ['-NoProfile', '-Command', '(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory'], { encoding: 'utf8', timeout: 5000 }) / 2 ** 20 } catch { return os.freemem() / 2 ** 30 } }
const alive = () => { let n = 0; const d = path.join(root, '.profiles'); for (const x of fs.existsSync(d) ? fs.readdirSync(d) : []) try { process.kill(+fs.readFileSync(path.join(d, x, 'pid'), 'utf8'), 0); n++ } catch {} return n }
for (let i = 0; alive() >= 8 || headroom() < 5; i++) {
  if (i === 0) console.log('电脑较忙，排队等待…')
  if (i >= 24) { console.error('仍然太忙，没有启动。先做不需要窗口的工作（类型检查、读代码），过几分钟再试；用完的窗口请马上 stop'); process.exit(1) }
  await new Promise((r) => setTimeout(r, 3000))
}
const port = want, out = path.resolve(root, arg('out', 'dist'))
const profile = path.join(root, '.profiles', arg('profile', 'p' + port))
fs.mkdirSync(profile, { recursive: true })
const live = process.argv.includes('--live')
// 每次启动都换上最新主进程：旧构建没有"屏幕外、静音、不抢焦点"的设置，会打扰用户
const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['electron'], alias: { '@': path.join(root, 'src/renderer'), '@shared': path.join(root, 'src/shared') }, logLevel: 'warning' }
await Promise.all([['main/main', 'main'], ['preload/preload', 'preload']].map(([i, o]) => esbuild({ ...common, entryPoints: [path.join(root, `src/${i}.ts`)], outfile: path.join(out, `main/${o}.cjs`) })))
if (!live && !fs.readFileSync(path.join(out, 'main/main.cjs'), 'utf8').includes('setSkipTaskbar')) { console.error('主进程缺少后台运行设置，拒绝启动'); process.exit(1) }
const p = spawn(electron, [path.join(out, 'main/main.cjs'), `--remote-debugging-port=${port}`, ...(process.env.BILI_FLAGS ?? "").split(" ").filter(Boolean)], {
  detached: true, stdio: 'ignore', env: { ...process.env, BILI_PROFILE: profile, ...(live ? {} : { BILI_BRIDGE: '1', BILI_START: arg('start', 'settings') }) } })
p.unref()
fs.writeFileSync(path.join(profile, 'pid'), String(p.pid))
for (let i = 0; i < 160; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (l.some((x) => x.type === 'page')) { console.log('running pid', p.pid, 'port', port, 'log', path.join(profile, 'bili-neo.log')); process.exit(0) } } catch {} await new Promise((r) => setTimeout(r, 250)) }
console.error('启动失败，看日志', profile); process.exit(1)
