// 像 agent 一样调用 MCP。node scripts/mcp-call.mjs [--live] list | <工具名> '<JSON 参数>' …
// 默认连测试窗口（run.mjs 启动的），--live 连正在用的 Cilicili
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import path from 'node:path'
import { electron, releaseDir, root } from './kernel.mjs'
const a = process.argv.slice(2), live = a[0] === '--live' && a.shift(), max = Number(process.env.MAX ?? 1500)
const file = live ? path.join(releaseDir, 'resources/app/dist/mcp/server.mjs') : path.join(root, process.env.OUT ?? '.out/top2', 'mcp/server.mjs')
const c = new Client({ name: 'test', version: '1' })
await c.connect(new StdioClientTransport({ command: electron, args: [file], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ...(live ? {} : { BILI_PIPE: '\\\\.\\pipe\\bilineo-agent-test' }) } }))
if (a[0] === 'list') console.log((await c.listTools()).tools.map((t) => `${t.name}(${Object.keys(t.inputSchema.properties ?? {}).join(', ')})`).join('\n'))
else for (let i = 0; i < a.length; i += 2) {
  const t0 = Date.now(), r = await c.callTool({ name: a[i], arguments: JSON.parse(a[i + 1] ?? '{}') }), t = r.content[0].text
  console.log(`\n=== ${a[i]} ${r.isError ? '失败' : 'ok'} ${((Date.now() - t0) / 1000).toFixed(1)}s ${t.length} 字\n${t.slice(0, max)}`)
}
await c.close()
