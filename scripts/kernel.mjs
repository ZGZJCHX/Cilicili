// 项目自带的 Electron 内核位置和版本；没下载过就补下载
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
export const root = path.resolve(import.meta.dirname, '..')
const pkg = path.join(root, 'node_modules/electron')
export const kernel = path.join(pkg, 'dist')
if (!fs.existsSync(path.join(kernel, 'electron.exe'))) execFileSync(process.execPath, [path.join(pkg, 'install.js')], { stdio: 'inherit' })
export const electron = path.join(kernel, 'electron.exe')
export const version = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version
/** 打包输出：作者自己的目录布局放在仓库旁边，其他情况放仓库里 */
const beside = path.resolve(root, '../release/BiliNeo')
export const releaseDir = fs.existsSync(beside) ? beside : path.join(root, 'release/Cilicili')
