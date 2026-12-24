// node scripts/build.mjs [--out 目录]   构建主进程、preload、界面。多个代理并行时各自用不同的 --out。
import { build as esbuild } from 'esbuild'
import { build as vite } from 'vite'
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'
const root = path.resolve(import.meta.dirname, '..')
const i = process.argv.indexOf('--out')
const out = path.resolve(root, i > 0 ? process.argv[i + 1] : 'dist')
export const alias = { '@': path.join(root, 'src/renderer'), '@shared': path.join(root, 'src/shared') }
const dir = path.join(root, 'src/main/features')
const feats = fs.readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.startsWith('_') && !f.endsWith('.test.ts'))
const gen = `// 自动生成，勿改\nimport { setupFeature } from '../feature'\n${feats.map((f, n) => `import f${n} from './${f.slice(0, -3)}'`).join('\n')}\nexport const registerFeatures = () => { ${feats.map((_, n) => `setupFeature(f${n})`).join('; ')} }\n`
const gf = path.join(dir, '_index.ts')
if (!fs.existsSync(gf) || fs.readFileSync(gf, 'utf8') !== gen) fs.writeFileSync(gf, gen)
// 测试构建：别人正在写、还没落盘的文件用空组件顶替，不挡住其他代理；正式构建（dist）照常报错
const lenient = path.basename(out) !== 'dist'
const stub = { name: 'stub-missing', enforce: 'pre', async resolveId(id, from) {
  if (!from || !/^(\.|@\/)/.test(id) || !from.replaceAll('\\', '/').includes('/features/')) return
  if (await this.resolve(id, from, { skipSelf: true })) return
  console.warn('缺文件，先用占位：', id, '<-', path.relative(root, from)); return '\0missing:' + id.replace(/\.css$/, '')
}, load(id) { if (id.startsWith('\0missing:')) return 'export default function Missing() { return null }' } }
const common = { bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['electron'], alias, logLevel: 'warning' }
await Promise.all([
  esbuild({ ...common, entryPoints: [path.join(root, 'src/main/main.ts')], outfile: path.join(out, 'main/main.cjs') }),
  esbuild({ ...common, entryPoints: [path.join(root, 'src/preload/preload.ts')], outfile: path.join(out, 'main/preload.cjs') }),
  esbuild({ ...common, format: 'esm', outExtension: { '.js': '.mjs' }, entryPoints: [path.join(root, 'src/mcp/server.ts')], outdir: path.join(out, 'mcp'), banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } }),
  vite({ root: path.join(root, 'src/renderer'), base: './', configFile: false, plugins: [...(lenient ? [stub] : []), react()], resolve: { alias }, logLevel: 'warn', build: { outDir: path.join(out, 'renderer'), emptyOutDir: true, target: 'chrome150', chunkSizeWarningLimit: 4000, rolldownOptions: lenient ? { shimMissingExports: true } : {} } }),
])
console.log('built ->', out)
