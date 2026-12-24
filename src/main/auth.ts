import { ipcMain, session } from 'electron'
import type { QrPoll } from '@shared/ipc'
import { UA, emit, log } from './context'
import { apiData, cookie, ensureDevice, request, resetWbi } from './api'

const PASSPORT = 'https://passport.bilibili.com'
export function registerAuth() {
  ipcMain.handle('auth:qrStart', async () => {
    const d = await apiData<{ url: string; qrcode_key: string }>({ url: `${PASSPORT}/x/passport-login/web/qrcode/generate` })
    return { url: d.url, key: d.qrcode_key }
  })
  ipcMain.handle('auth:qrPoll', async (_e, key: string): Promise<QrPoll> => {
    try {
      await ensureDevice()
      const r = await session.defaultSession.fetch(`${PASSPORT}/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(key)}`, { headers: { 'user-agent': UA, referer: 'https://www.bilibili.com/' }, credentials: 'include' })
      const d = ((await r.json()) as any).data // 成功时 Set-Cookie 由会话自己保存
      if (d.code === 86101) return { state: 'waiting' }
      if (d.code === 86090) return { state: 'scanned' }
      if (d.code === 86038) return { state: 'expired' }
      if (d.code !== 0) return { state: 'error', message: d.message }
      await session.defaultSession.cookies.flushStore()
      resetWbi()
      emit('auth:changed')
      return { state: 'done' }
    } catch (e: any) { log('qr poll', e); return { state: 'error', message: String(e?.message ?? e) } }
  })
  ipcMain.handle('auth:logout', async () => {
    await request({ url: `${PASSPORT}/login/exit/v2`, method: 'POST', form: { biliCSRF: await cookie('bili_jct') } })
    for (const n of ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid']) await session.defaultSession.cookies.remove('https://www.bilibili.com', n)
    resetWbi()
    emit('auth:changed')
  })
}
