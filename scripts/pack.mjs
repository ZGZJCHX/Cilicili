// node scripts/pack.mjs [--out 目录] [--dist]   构建并打成可直接运行的目录；--dist 再做成安装包和免安装 zip，放在 release/dist
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import * as ResEdit from 'resedit'
import { kernel, releaseDir, root, version } from './kernel.mjs'
// 刚关掉的程序过一会儿才放开文件，等几次再算失败
const retry = async (fn) => { for (let n = 0; ; n++) try { return fn() } catch (e) { if (n >= 20 || !/^(EBUSY|EPERM|EACCES|UNKNOWN)$/.test(e.code)) throw e; await new Promise((r) => setTimeout(r, 300)) } }
const dist = process.argv.includes('--dist'), i = process.argv.indexOf('--out')
const out = i > 0 ? path.resolve(process.argv[i + 1]) : dist ? path.join(path.dirname(releaseDir), 'win-unpacked') : releaseDir, exe = path.join(out, 'Cilicili.exe')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
execFileSync(process.execPath, [path.join(root, 'scripts/build.mjs')], { stdio: 'inherit' })
fs.mkdirSync(out, { recursive: true })
// 内核只在第一次或版本变化时复制；界面代码每次更新
const mark = path.join(out, 'kernel.txt'), stamp = `${version} ${pkg.version}`
if (!fs.existsSync(exe) || !fs.existsSync(mark) || fs.readFileSync(mark, 'utf8') !== stamp) {
  await retry(() => fs.cpSync(kernel, out, { recursive: true }))
  for (const f of fs.readdirSync(path.join(out, 'locales'))) if (!/^(zh-CN|zh-TW|en-US)\.pak$/.test(f)) fs.rmSync(path.join(out, 'locales', f)) // 界面只有中文，其余语言包用不到
  const bin = ResEdit.NtExecutable.from(fs.readFileSync(path.join(kernel, 'electron.exe')), { ignoreCert: true }), res = ResEdit.NtExecutableResource.from(bin)
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(root, 'src/renderer/public/icon.ico')))
  const g = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)[0]
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, ico.icons.map((x) => x.data))
  const v = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0], l = v.getAllLanguagesForStringValues()[0]
  v.setStringValues(l, { FileDescription: 'Cilicili', ProductName: 'Cilicili', OriginalFilename: 'Cilicili.exe', InternalName: 'Cilicili', CompanyName: '', LegalCopyright: '' })
  const n = pkg.version.split('.').map(Number); v.setFileVersion(n[0], n[1], n[2], 0, l.lang); v.setProductVersion(n[0], n[1], n[2], 0, l.lang); v.outputToResourceEntries(res.entries)
  res.outputResource(bin); await retry(() => fs.writeFileSync(exe, Buffer.from(bin.generate()))); fs.rmSync(path.join(out, 'electron.exe'), { force: true })
  fs.writeFileSync(mark, stamp)
}
fs.rmSync(path.join(out, 'resources/default_app.asar'), { force: true })
const app = path.join(out, 'resources/app')
fs.rmSync(app, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 }); fs.mkdirSync(app, { recursive: true })
fs.cpSync(path.join(root, 'dist'), path.join(app, 'dist'), { recursive: true })
fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: pkg.name, productName: pkg.productName, version: pkg.version, main: pkg.main }))
// 自动更新的来源（electron-updater 读它）
const feed = { provider: 'github', owner: 'ZGZJCHX', repo: 'Cilicili' }
fs.writeFileSync(path.join(out, 'resources/app-update.yml'), Object.entries({ ...feed, updaterCacheDirName: 'cilicili-updater' }).map(([k, v]) => `${k}: ${v}\n`).join(''))
if (i < 0) fs.rmSync(path.join(out, 'BiliNeo.exe'), { force: true, maxRetries: 20, retryDelay: 300 }) // 改名前的程序
console.log('packed ->', exe)
if (dist) {
  // 安装包：只装给当前用户，不需要管理员；卸载时保留登录和设置
  const conf = path.join(path.dirname(out), 'builder.json'), icon = path.join(root, 'src/renderer/public/icon.ico'), to = path.join(path.dirname(out), 'dist')
  fs.writeFileSync(conf, JSON.stringify({
    appId: 'neo.bili.desktop', productName: 'Cilicili', electronVersion: version, directories: { output: to }, publish: feed, // 只用来生成 latest.yml，不上传
    win: { icon, target: ['nsis', 'zip'], signAndEditExecutable: false, artifactName: 'Cilicili-${version}-win-x64.${ext}' },
    nsis: { oneClick: false, perMachine: false, allowElevation: false, allowToChangeInstallationDirectory: true, installerLanguages: ['zh_CN'], language: '2052', shortcutName: 'Cilicili', artifactName: 'Cilicili-${version}-setup.${ext}', installerIcon: icon, uninstallerIcon: icon, deleteAppDataOnUninstall: false },
  }))
  // 同名的 zip 在，electron-builder 就不重做，会把旧代码发出去
  const mine = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
  for (const f of fs.existsSync(to) ? fs.readdirSync(to) : []) if (f.startsWith(`Cilicili-${mine}-`)) fs.rmSync(path.join(to, f))
  execFileSync('npx', ['--yes', 'electron-builder@26.18.0', '--win', '--x64', '--prepackaged', `"${out}"`, '--config', `"${conf}"`, '--publish', 'never'], { cwd: root, stdio: 'inherit', shell: true })
  fs.rmSync(conf)
  console.log(fs.readdirSync(to).filter((f) => /\.(exe|zip|blockmap|yml)$/.test(f) && !f.startsWith('builder-')).map((f) => `${path.join(to, f)}  ${(fs.statSync(path.join(to, f)).size / 2 ** 20).toFixed(1)} MB`).join('\n'))
}
