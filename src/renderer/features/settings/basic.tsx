import { Fragment } from 'react'
import { Copy, FolderOpen } from 'lucide-react'
import { setSettings, useSettings } from '@/lib/settings'
import { Button, Segmented, Select, toast, toastError } from '@/ui'
import type { Settings, ThemeMode } from '@shared/ipc'
import { UPDATE, useUpdate } from './global'
import { Group, Range, Row, Toggle } from './Row'
import s from './settings.module.css'

const set = (p: Parameters<typeof setSettings>[0]) => void setSettings(p).catch(toastError)
const pct = (v: number) => Math.round(v * 100) + '%'

export function General() {
  const theme = useSettings((x) => x.theme), zoom = useSettings((x) => x.zoom)
  const notify = useSettings((x) => x.notifyMessages), tray = useSettings((x) => x.closeToTray)
  return <div className={s.cols}>
    <div>
    <Group title="外观">
      <Row title="主题"><Segmented<ThemeMode> value={theme} onChange={(v) => set({ theme: v })} options={[{ value: 'dark', label: '深色' }, { value: 'light', label: '浅色' }, { value: 'system', label: '跟随系统' }]} /></Row>
      <Row title="界面缩放"><Segmented value={zoom} onChange={(v) => set({ zoom: v })} options={[0.9, 1, 1.1, 1.25, 1.5].map((v) => ({ value: v, label: pct(v) }))} /></Row>
    </Group>
    <Group title="通知与窗口">
      <Toggle title="新消息通知" hint="收到私信、回复、@ 时弹出系统通知" on={notify} onChange={(v) => set({ notifyMessages: v })} />
      <Row title="点关闭按钮时" hint={tray ? '留在托盘继续运行，从托盘图标右键退出' : '直接退出，不再接收消息通知'}>
        <Segmented value={tray ? 'tray' : 'quit'} onChange={(v) => set({ closeToTray: v === 'tray' })} options={[{ value: 'tray', label: '最小化到托盘' }, { value: 'quit', label: '退出' }]} />
      </Row>
    </Group>
    </div>
    <About />
  </div>
}

const QUALITY = [[0, '自动最高'], [127, '8K'], [126, '杜比视界'], [125, 'HDR'], [120, '4K'], [116, '1080P 60帧'], [112, '1080P 高码率'], [80, '1080P'], [64, '720P'], [32, '480P']] as const

export function Playback() {
  const quality = useSettings((x) => x.quality), codec = useSettings((x) => x.codec)
  const autoplay = useSettings((x) => x.autoplay), autoNext = useSettings((x) => x.autoNext), loud = useSettings((x) => x.loudnessNormalize)
  const cdn = useSettings((x) => x.cdnRace), hdr = useSettings((x) => x.hdr), sub = useSettings((x) => x.subtitle)
  return <div className={s.cols}>
    <div>
      <Group title="画质">
        <Row title="默认清晰度" hint="视频没有这一档时用最接近的一档"><Select value={quality} onChange={(v) => set({ quality: v })} options={QUALITY.map(([value, label]) => ({ value: value as number, label }))} /></Row>
        <Toggle title="优先播放 HDR" hint="屏幕开着 HDR 时，自动档直接放 HDR 版本" on={hdr} onChange={(v) => set({ hdr: v })} />
        <Row title="视频编码"><Segmented<Settings['codec']> value={codec} onChange={(v) => set({ codec: v })} options={[{ value: 'auto', label: '自动' }, { value: 'hevc', label: 'HEVC' }, { value: 'avc', label: 'AVC' }, { value: 'av1', label: 'AV1' }]} /></Row>
      </Group>
      <Group title="字幕">
        <Toggle title="默认显示字幕" hint="有字幕的视频打开时直接显示" on={sub.on} onChange={(v) => set({ subtitle: { on: v } })} />
        <Range title="字号" value={sub.scale} min={0.6} max={2} step={0.1} format={pct} onChange={(v) => set({ subtitle: { scale: v } })} />
        <Range title="底色" value={sub.background} min={0} max={1} step={0.05} format={pct} onChange={(v) => set({ subtitle: { background: v } })} />
      </Group>
    </div>
    <Group title="播放行为">
      <Toggle title="自动播放" hint="打开视频后直接开始" on={autoplay} onChange={(v) => set({ autoplay: v })} />
      <Toggle title="自动连播" hint="播完接着放下一个" on={autoNext} onChange={(v) => set({ autoNext: v })} />
      <Toggle title="响度均衡" hint="让不同视频的音量差不多大" on={loud} onChange={(v) => set({ loudnessNormalize: v })} />
      <Toggle title="加速下载" hint="多条连接同时下，慢了自动换服务器" on={cdn} onChange={(v) => set({ cdnRace: v })} />
    </Group>
  </div>
}

const KEYS: [string, [string, string[]][]][] = [
  ['播放', [['播放 / 暂停', ['空格', 'K']], ['后退 / 前进 5 秒', ['←', '→']], ['音量增减', ['↑', '↓']], ['静音', ['M']], ['按住 3 倍速', ['→', '鼠标右键']], ['倍速减 / 加', ['[', ']']], ['下一个', ['N']], ['跳到 0%～90%', ['0～9']], ['逐帧后退 / 前进', [',', '.']]]],
  ['画面', [['全屏', ['F']], ['宽屏', ['W']], ['网页全屏', ['T']], ['退出全屏 / 宽屏', ['Esc']], ['开关弹幕', ['D']]]],
  ['全局', [['搜索', ['Ctrl', 'K']], ['后退', ['Alt', '←']], ['前进', ['Alt', '→']]]],
]
const COMBO = new Set(['搜索', '后退', '前进'])

export function Shortcuts() {
  return <div className={s.keys}>{KEYS.map(([g, list]) => <Group key={g} title={g}>
    {list.map(([name, keys]) => <Row key={name} title={name}><span className={s.kbds}>{keys.map((k, i) => <Fragment key={k}>{i > 0 && <i>{g === '全局' && COMBO.has(name) ? '+' : '/'}</i>}<kbd>{k}</kbd></Fragment>)}</span></Row>)}
  </Group>)}</div>
}

/** 版本、更新状态和这时能做的一件事 */
function Version() {
  const u = useUpdate(), act = UPDATE[u.phase === 'found' && !u.installable ? 'page' : u.phase]
  const text = { idle: '', checking: '正在检查', latest: '已是最新', found: `有新版 ${u.version}`, downloading: `正在下载 ${u.version}，${Math.floor((u.progress ?? 0) * 100)}%`, ready: `新版 ${u.version} 已准备好`, error: u.error }[u.phase]
  return <Row title={<>版本 <span className="num selectable">{window.bili.env.version}</span></>} hint={text && <span className="num" role="status">{text}</span>}>
    <Button small kind={u.phase === 'ready' || u.phase === 'found' ? 'primary' : undefined} busy={u.phase === 'checking'} disabled={u.phase === 'downloading'} onClick={() => act.run().catch(toastError)}>{act.label}</Button>
  </Row>
}

/** 东西少，不单独占一个分区，放在通用里 */
function About() {
  const { readonly } = window.bili.env, auto = useSettings((x) => x.autoUpdate)
  return <Group title="关于">
    <Version />
    <Toggle title="自动更新" hint="打开时下载新版，关掉窗口后装好，再打开就是新版" on={auto} onChange={(v) => set({ autoUpdate: v })} />
    {readonly && <Row title="测试模式" hint="写操作都会被拦截" />}
    <Row title="AI 助手" hint="让 Claude 等助手查视频、字幕、评论和私信，只读"><Button small icon={<Copy size={15} />} onClick={() => window.bili.invoke<string>('agent:config').then((t) => window.bili.clipboard.writeText(t)).then(() => toast('已复制 MCP 配置'), toastError)}>复制 MCP 配置</Button></Row>
    <Row title="日志"><Button small icon={<FolderOpen size={15} />} onClick={() => window.bili.invoke('settings:openLogs').catch(toastError)}>打开日志目录</Button></Row>
  </Group>
}
