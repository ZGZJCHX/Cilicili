// 设计规范检查：node scripts/lint-style.mjs [只看路径里含这些字的文件...]
// 圆角、字号、字重、字间距、行距、间距、控件高度、时长、曲线只能用 docs/UI-语言.md 里的档位。
// 确实要例外时，在同一行写注释 /* 例外：理由 */。
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
const SRC = path.resolve(import.meta.dirname, '../src/renderer')
const SPACE = [0, 1, 2, 4, 6, 8, 12, 16, 20, 24, 28, 32, 40, 48, 56, 64, 72, 80, 96]
const px = (v) => [...v.replace(/calc\([^;]*\)|clamp\([^;]*\)|max\([^;]*\)|min\([^;]*\)|var\([^)]*\)/g, ' ').matchAll(/(?<![\w.#-])-?(\d*\.?\d+)px/g)].map((m) => +m[1])
const RULES = [
  [/^border(-\w+){0,2}-radius$/, (v, w) => /var\(--r-(sm|pop|cover)\)/.test(v) || (px(v).some((n) => n > 4)) ? '圆角用 --r-lg 24 / --r-in 18 / --r-md 12 / --r-xs 6 / --r-full' : 0],
  [/^font-size$/, (v) => /^(var\(--fs-|inherit|\.\d+em|1em|0$)/.test(v) ? 0 : '字号用 --fs-*'],
  [/^font-weight$/, (v) => /^(400|500|inherit|500 700)$/.test(v) ? 0 : '字重只有 400 和 500'],
  [/^font$/, (v) => /^inherit$/.test(v) || (/var\(--fs-/.test(v) && !/\/\s*[\d.]/.test(v)) ? 0 : 'font 简写里字号用 --fs-*，行高用 --lh-*'],
  [/^letter-spacing$/, (v) => /^(var\(--ls-|0$|normal)/.test(v) ? 0 : '字间距用 --ls-*，正文一律 0'],
  [/^line-height$/, (v) => /^(var\(--lh-|0$|1$|inherit)/.test(v) ? 0 : '行高用 --lh-*'],
  [/^((row-|column-)?gap|(padding|margin)(-\w+){0,2})$/, (v) => { const bad = px(v).filter((n) => !SPACE.includes(n)); return bad.length ? `间距 ${[...new Set(bad)].join('、')} 不在档位里（${SPACE.filter((n) => n > 1 && n < 50).join('/')}）` : 0 }],
  [/^(transition|animation)(-duration|-timing-function)?$/, (v) => {
    if (/infinite|linear|pulse|flash/.test(v)) return 0
    if (/(?<![\w.-])(\d*\.)?\d+m?s\b/.test(v.replace(/\b0m?s\b/g, ''))) return '时长用 --t-out 90 / --t-fast 120 / --t-mid 220 / --t-spring 260 / --t-slow 500'
    return /cubic-bezier|ease-in|ease-out/.test(v) ? '曲线用 --ease / --spring / --glide' : 0 }],
]
const TSX = [[/borderRadius: *(\d+)/g, (n) => n > 4 && '内联圆角用变量'], [/(?:margin\w*|padding\w*|gap): *(\d+)/g, (n) => !SPACE.includes(+n) && `内联间距 ${n} 不在档位里`], [/fontSize: *(\d+)/g, () => '内联字号用变量'], [/lineHeight: *([\d.]+)/g, (n) => n > 1 && '内联行高用变量']]
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])
export function lint(only = []) {
  const out = []
  for (const f of walk(SRC)) {
    const rel = path.relative(SRC, f).replaceAll('\\', '/')
    if (/harmony\.css|tokens\.css/.test(rel) || (only.length && !only.some((x) => rel.includes(x)))) continue
    if (!/\.(css|tsx)$/.test(rel)) continue
    let inComment = false
    fs.readFileSync(f, 'utf8').split('\n').forEach((raw, i) => {
      if (raw.includes('例外：')) return
      let line = inComment ? (raw.includes('*/') ? raw.slice(raw.indexOf('*/') + 2) : '') : raw
      line = line.replace(/\/\*.*?\*\//g, ''); inComment = line.includes('/*') || (inComment && !raw.includes('*/')); if (line.includes('/*')) line = line.slice(0, line.indexOf('/*'))
      if (rel.endsWith('.css')) for (const [, k, v] of line.matchAll(/(?<=^|[{;\s])([a-z-]+)\s*:\s*([^;{}]+)(?=[;}]|$)/g)) for (const [re, t] of RULES) { if (!re.test(k)) continue; const m = t(v.trim().replace(/\s*!important$/, '')); if (m) out.push({ file: rel, line: i + 1, text: `${k}: ${v.trim()}`, why: m }) }
      else for (const [re, t] of TSX) for (const m of line.matchAll(re)) { const w = t(m[1]); if (w) out.push({ file: rel, line: i + 1, text: m[0], why: w }) }
    })
  }
  return out
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = lint(process.argv.slice(2))
  for (const x of r) console.log(`${x.file}:${x.line}  ${x.text}  → ${x.why}`)
  console.log(r.length ? `共 ${r.length} 处不合规范` : '全部符合规范'); process.exitCode = r.length ? 1 : 0
}
