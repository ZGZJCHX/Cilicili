import { contextBridge, ipcRenderer as ipc, webUtils } from 'electron'
import type { BiliBridge } from '@shared/ipc'
const subs = new Map<string, Set<(...a: any[]) => void>>()
ipc.on('push', (_e, event: string, ...args) => subs.get(event)?.forEach((f) => f(...args)))
const bridge: BiliBridge = {
  request: (r) => ipc.invoke('api:request', r),
  invoke: (ch, ...a) => ipc.invoke('feat:' + ch, ...a),
  on(event, cb) {
    let s = subs.get(event)
    if (!s) subs.set(event, (s = new Set()))
    s.add(cb)
    return () => { s!.delete(cb) }
  },
  settings: { getSync: () => ipc.sendSync('settings:getSync'), set: (p) => ipc.invoke('settings:set', p) },
  store: { get: (k) => ipc.invoke('store:get', k), set: (k, v) => ipc.invoke('store:set', k, v) },
  auth: { qrStart: () => ipc.invoke('auth:qrStart'), qrPoll: (k) => ipc.invoke('auth:qrPoll', k), logout: () => ipc.invoke('auth:logout') },
  win: {
    minimize: () => ipc.send('win', 'minimize'), toggleMaximize: () => ipc.send('win', 'max'), close: () => ipc.send('win', 'close'),
    setFullscreen: (on) => ipc.invoke('win:fullscreen', on), setDark: (dark) => ipc.send('win', 'dark', dark),
  },
  clipboard: { writeText: (t) => ipc.invoke('clip:text', t), writeImage: (u) => ipc.invoke('clip:image', u) },
  filePath: (f) => webUtils.getPathForFile(f),
  openExternal: (u) => ipc.invoke('shell:open', u),
  saveAs: (u, n) => ipc.invoke('shell:saveAs', u, n),
  env: ipc.sendSync('env'),
}
contextBridge.exposeInMainWorld('bili', bridge)
