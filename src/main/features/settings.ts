import { app, shell } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { Feature } from '../feature'

export default {
  name: 'settings',
  setup({ handle }) {
    // 在资源管理器里定位日志文件；还没有日志时打开所在目录
    handle('openLogs', () => {
      const dir = app.getPath('userData'), file = path.join(dir, 'bili-neo.log')
      if (fs.existsSync(file)) shell.showItemInFolder(file)
      else return shell.openPath(dir)
    })
  },
} satisfies Feature
