/** 主进程与界面之间的全部契约。两边都从这里取类型。 */
export interface ApiRequest {
  url: string
  method?: 'GET' | 'POST'
  /** 查询参数；undefined / null 会被丢掉 */
  params?: Record<string, unknown>
  /** POST 表单（application/x-www-form-urlencoded） */
  form?: Record<string, unknown>
  /** POST JSON */
  json?: unknown
  /** multipart 字段；二进制用 { bytes, name, type } */
  multipart?: Record<string, string | number | { bytes: ArrayBuffer; name: string; type: string }>
  /** 自动加 wbi 签名 */
  wbi?: boolean
  /** POST 默认把 csrf 放进表单/multipart；'query' 放到查询串；'both' 两处都放；false 不带 */
  csrf?: boolean | 'query' | 'both'
  /** 默认 https://www.bilibili.com/ */
  referer?: string
  headers?: Record<string, string>
  /** 默认 json */
  as?: 'json' | 'text' | 'bytes'
  /** 毫秒，默认 15000 */
  timeout?: number
}
export interface ApiResponse {
  status: number
  /** as=json 时是解析后的对象；bytes 时是 ArrayBuffer；text 时是字符串 */
  body: unknown
  /** 网络层失败（超时、断网）时有值，此时 status=0 */
  error?: string
}
export interface QrPoll { state: 'waiting' | 'scanned' | 'expired' | 'done' | 'error'; message?: string }

export type ThemeMode = 'dark' | 'light' | 'system'
export interface Settings {
  theme: ThemeMode
  /** 界面缩放，1 = 100% */
  zoom: number
  closeToTray: boolean
  /** 播放 */
  quality: number // 0 = 自动最高
  codec: 'auto' | 'hevc' | 'avc' | 'av1'
  volume: number // 0..1
  muted: boolean
  rate: number
  autoplay: boolean
  autoNext: boolean
  loudnessNormalize: boolean
  cdnRace: boolean
  /** 自动档在 HDR 屏幕上优先放 HDR */ hdr: boolean
  /** 弹幕 */
  danmaku: {
    on: boolean; opacity: number; scale: number; speed: number; area: number
    density: 'less' | 'normal' | 'all'; top: boolean; bottom: boolean; scroll: boolean; colorful: boolean
    bold: boolean; weight: number // 0..11 智能屏蔽等级
  }
  subtitle: { on: boolean; scale: number; background: number }
  notifyMessages: boolean
  /** 后台检查新版并下载好，等用户点重启 */
  autoUpdate: boolean
}
export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark', zoom: 1, closeToTray: true,
  quality: 0, codec: 'auto', volume: 0.8, muted: false, rate: 1, autoplay: true, autoNext: true,
  loudnessNormalize: true, cdnRace: true, hdr: true,
  danmaku: { on: true, opacity: 0.8, scale: 1, speed: 1, area: 0.5, density: 'normal', top: true, bottom: true, scroll: true, colorful: true, bold: false, weight: 3 },
  subtitle: { on: false, scale: 1, background: 0.6 },
  notifyMessages: true,
  autoUpdate: true,
}
/** 程序更新的状态，主进程推送 update:state */
export interface UpdateState {
  /** found = 有新版但还没下载；ready = 安装包已下载并核对过 */
  phase: 'idle' | 'checking' | 'latest' | 'found' | 'downloading' | 'ready' | 'error'
  /** 新版本号 */
  version?: string
  /** 0..1 */
  progress?: number
  /** found 时：能在程序里下载安装；false 只能去发布页 */
  installable?: boolean
  error?: string
}

/** preload 暴露为 window.bili */
export interface BiliBridge {
  request(req: ApiRequest): Promise<ApiResponse>
  /** 主进程功能模块（src/main/features/<名>.ts）注册的调用，通道名 "<名>:<动作>" */
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>
  /** 主进程推送的事件，返回取消订阅函数 */
  on(event: string, cb: (...args: any[]) => void): () => void
  settings: { getSync(): Settings; set(patch: DeepPartial<Settings>): Promise<Settings> }
  /** 每个功能自己的持久化 JSON（userData/data/<key>.json） */
  store: { get<T>(key: string): Promise<T | null>; set(key: string, value: unknown): Promise<void> }
  auth: { qrStart(): Promise<{ url: string; key: string }>; qrPoll(key: string): Promise<QrPoll>; logout(): Promise<void> }
  win: { minimize(): void; toggleMaximize(): void; close(): void; setFullscreen(on: boolean): Promise<void>; /** 窗口底色跟着主题，缩放窗口时不闪 */ setDark(dark: boolean): void }
  clipboard: { writeText(t: string): Promise<void>; writeImage(url: string): Promise<boolean> }
  openExternal(url: string): Promise<void>
  /** 用户选中或拖入的文件在本机的完整路径 */
  filePath(f: File): string
  /** 另存网络图片/文件，弹系统保存框 */
  saveAs(url: string, name: string): Promise<boolean>
  env: { readonly: boolean; bridge: boolean; version: string }
}
export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] }
