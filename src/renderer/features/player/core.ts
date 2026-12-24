/** 播放核心：取流、shaka、换线、音量、进度上报、媒体会话。不含界面。 */
import type shakaT from 'shaka-player/dist/shaka-player.dash'
import { A, ApiError, api } from '@/lib/api'
import { getMe } from '@/lib/me'
import { nav } from '@/lib/nav'
import { player, playerCommands, usePlayer, type PlayTarget } from '@/lib/player-bus'
import { getSettings, setSettings } from '@/lib/settings'
import { duration as fmt, img } from '@/lib/format'
import { toast, toastError } from '@/ui'
import { expand, ExpiredError, fetchParallel, OfflineError, probe, Scoreboard, short, type Stats } from './cdn'
import { buildMpd, codecOrder, fileOf, fitScreen, pickAudio, pickHdr, pickVideos, SPECIAL, urlsOf, type AudioPref, type Dash, type DashStream, type Family } from './mpd'
import { FRESH, hud, ui, useUi, type Fit, type PlayError, type Quality } from './state'

type Shaka = typeof shakaT
interface Volume { measured_i: number; measured_tp: number; target_i: number; target_tp: number }
interface PlayInfo {
  dash?: Dash; durl?: { url: string; backup_url?: string[] | null; length: number }[]
  support_formats?: { quality: number; new_description: string; superscript?: string; need_vip?: boolean; need_login?: boolean }[]
  last_play_time?: number; last_play_cid?: number; volume?: Volume; is_drm?: boolean; is_preview?: number
  clip_info_list?: { start: number; end: number; clipType: string }[]
}

export const video = document.createElement('video')
video.crossOrigin = 'anonymous'; video.preload = 'auto'; video.playsInline = true

let shaka: Shaka | null = null, engine: InstanceType<Shaka['Player']> | null = null
/** 每次换视频加一，异步回来的旧结果据此作废 */
let gen = 0
let cur: PlayTarget | null = null, info: PlayInfo | null = null, streams: DashStream[] = [], audioStream: DashStream | null = null
let subType = 0
const alive = (g: number) => g === gen

// ---------- 换线 ----------
export const board = new Scoreboard()
export const cdnLog: string[] = []
const say = (s: string) => { if (s.startsWith('换线')) ui({ switching: true }); cdnLog.push(new Date().toTimeString().slice(0, 8) + ' ' + s); if (cdnLog.length > 200) cdnLog.shift() }
;(window as any).__cdn = { log: cdnLog, stats: () => Object.entries(board.stats).map(([h, x]) => ({ 线路: short(h), MBps: +(x.bps / 1048576).toFixed(2), 首字节: Math.round(x.ttfb), 可用: x.badUntil < Date.now() })) }
const statsReady = window.bili.store.get<Stats>('cdn').then((s) => board.load(s), () => {}).then(() => window.bili.store.get<typeof board.total>('cdn-total')).then((t) => { if (t && Date.now() - t.at < 7 * 864e5) board.total = t }, () => {})
let saveT = 0
const saveStats = () => { saveT ||= window.setTimeout(() => { saveT = 0; void window.bili.store.set('cdn', board.stats); if (board.total.at) void window.bili.store.set('cdn-total', board.total) }, 5000) }
/** 文件名 → 能取到它的全部地址。重新取流后只换这里，播放器手里的旧地址照样能用 */
const files = new Map<string, string[]>()
function register(i: PlayInfo) {
  const d = i.dash; if (!d) return
  for (const s of [...d.video, ...(d.audio ?? []), ...(d.dolby?.audio ?? []), ...(d.flac?.audio ? [d.flac.audio] : [])]) files.set(fileOf(urlsOf(s)[0]), urlsOf(s))
  deadline = Number(new URL(urlsOf(d.video[0])[0]).searchParams.get('deadline')) * 1000 || Date.now() + 90 * 60e3
}
let deadline = 0, refreshing: Promise<void> | null = null
/** 签名约两小时过期，到点前或撞上 403 时悄悄换新 */
const refresh = () => (refreshing ??= (async () => { const t = cur; if (!t) return; const i = await fetchInfo(t); if (cur?.cid === t.cid) { register(i); say('播放地址已更新') } })().finally(() => { refreshing = null }))
export function ahead() {
  const b = video.buffered, t = video.currentTime
  for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.5 && b.end(i) >= t) return b.end(i) - t + (video.paused && b.end(i) - t > 1 ? 20 : 0)
  return 0
}
async function segment(uri: string, start: number, end: number, signal: AbortSignal, onProgress: (ms: number, b: number, left: number) => void) {
  const key = fileOf(uri)
  if (deadline && Date.now() > deadline - 120e3) await refresh().catch(() => {})
  let renewed = false
  const t0 = Date.now()
  for (let n = 0; ; n++) {
    const race = getSettings().cdnRace, urls = files.get(key) ?? [uri]
    try { const r = await fetchParallel({ urls: race ? expand(urls) : urls, start, end, board, ahead, race, signal, onProgress, log: say }); saveStats(); if (useUi.getState().offline || useUi.getState().switching) ui({ offline: false, switching: false }); return r }
    catch (e) {
      if (signal.aborted) throw e
      if (e instanceof ExpiredError) { if (renewed) throw e; renewed = true; say('地址过期，重新取流'); await refresh(); continue }
      // 断网：已经有画面就一直等网络回来，缓冲照播；还没起播的，稍等一下就如实报错
      if (!(e instanceof OfflineError) || (!video.readyState && Date.now() - t0 > 1500)) throw e
      board.forgive(); if (video.readyState) ui({ offline: true })
      await nap(video.paused ? 15000 : Math.min(5000, 500 * 2 ** n), signal)
    }
  }
}
/** 等一会儿；网络恢复、继续播放或被取消时提前醒 */
const nap = (ms: number, signal: AbortSignal) => new Promise<void>((r) => {
  const wake = () => { clearTimeout(t); removeEventListener('online', wake); video.removeEventListener('play', wake); signal.removeEventListener('abort', wake); r() }, t = setTimeout(wake, ms)
  addEventListener('online', wake); video.addEventListener('play', wake); signal.addEventListener('abort', wake)
})
let loadingShaka: Promise<Shaka> | null = null
const loadShaka = () => (loadingShaka ??= initShaka().catch((e) => { loadingShaka = null; throw e }))
async function initShaka(): Promise<Shaka> {
  const S = (await import('shaka-player/dist/shaka-player.dash')).default as Shaka
  S.polyfill.installAll()
  const plugin: shakaT.extern.SchemePlugin = (uri, req, type, progress, headers, cfg) => {
    const m = /bytes=(\d+)-(\d+)/.exec((req.headers as Record<string, string>).Range ?? '')
    if (!m || !/\.m4s/.test(uri)) return S.net.HttpFetchPlugin.parse(uri, req, type, progress, headers, cfg) as any
    const ctl = new AbortController(), t0 = performance.now()
    const p = segment(uri, +m[1], +m[2], ctl.signal, (ms, b, left) => progress(ms, b, left)).then(
      (r) => ({ uri, originalUri: uri, data: r.data, status: 206, headers: {}, timeMs: performance.now() - t0, fromCache: false, originalRequest: req }),
      (e) => { throw ctl.signal.aborted ? new S.util.Error(S.util.Error.Severity.CRITICAL, S.util.Error.Category.PLAYER, S.util.Error.Code.OPERATION_ABORTED) : new S.util.Error(S.util.Error.Severity.RECOVERABLE, S.util.Error.Category.NETWORK, S.util.Error.Code.HTTP_ERROR, uri, e, type) })
    return new S.util.AbortableOperation(p, async () => ctl.abort()) as any
  }
  // 清单是本地生成的，用一个自己的协议名交给 shaka（精简版不带 data: 支持）
  S.net.NetworkingEngine.registerScheme('bilimpd', ((uri: string, req: shakaT.extern.Request) => S.util.AbortableOperation.completed({ uri, originalUri: uri, data: new TextEncoder().encode(manifest).buffer, status: 200, headers: { 'content-type': 'application/dash+xml' }, timeMs: 0, fromCache: true, originalRequest: req })) as any, S.net.NetworkingEngine.PluginPriority.APPLICATION)
  S.net.NetworkingEngine.registerScheme('https', plugin, S.net.NetworkingEngine.PluginPriority.APPLICATION, true)
  engine = new S.Player()
  await engine.attach(video)
  const retry = { maxAttempts: 4, baseDelay: 300, backoffFactor: 2, fuzzFactor: 0.3, timeout: 0, stallTimeout: 0, connectionTimeout: 0 }
  engine.configure({
    // 网络抖动时多攒一点；提前并行取两段，摊薄海外的高延迟
    streaming: { bufferingGoal: 60, rebufferingGoal: START_GOAL, bufferBehind: 40, segmentPrefetchLimit: 2, retryParameters: retry, stallThreshold: 1, gapDetectionThreshold: 0.5, dontChooseCodecs: true },
    manifest: { retryParameters: retry }, mediaSource: { codecSwitchingStrategy: 'smooth' as any },
    abr: { useNetworkInformation: false, switchInterval: 6, restrictToScreenSize: false },
  })
  engine.addEventListener('error', (e: any) => onFatal(e.detail))
  engine.addEventListener('buffering', (e: any) => {
    // 播着播着断粮：攒 2 秒再放，免得一停一走。拖动只攒 1 秒，刚打开时够播就播
    if (e.buffering && begun && !video.seeking && performance.now() - soughtAt > 1500) {
      goal(2)
      // HDR 只有一档码率，跟不上时没法降，退回能自动升降的普通档
      if (autoHdr && !useUi.getState().offline) { noHdr = true; autoHdr = false; say('HDR 跟不上网速，换回普通档'); reload(); return }
    }
    stall()
  })
  for (const ev of ['adaptation', 'variantchanged', 'trackschanged']) engine.addEventListener(ev, syncPlaying)
  return (shaka = S)
}
const START_GOAL = 0.6
let goalNow = START_GOAL, begun = false, soughtAt = 0
function goal(s: number) { if (s !== goalNow) { goalNow = s; engine?.configure({ streaming: { rebufferingGoal: s } }) } }
/** 卡没卡住：shaka 攒缓冲时会把倍速压到 0，光看 video 的事件会漏掉 */
const stall = () => { const w = !video.ended && (video.readyState < 3 || (!!engine && engine.getMediaElement() === video && !video.src.startsWith('http') && engine.isBuffering())); if (useUi.getState().waiting !== w) ui({ waiting: w }) }
const syncPlaying = () => { const t = engine?.getVariantTracks().find((x) => x.active); if (t?.originalVideoId) ui({ playingQn: Number(t.originalVideoId.slice(1)) }) }

// ---------- 取流 ----------
async function fetchInfo(t: PlayTarget): Promise<PlayInfo> {
  if (t.kind === 'pgc') {
    const r = await api.get<any>(A + '/pgc/player/web/v2/playurl', { ep_id: t.epId, cid: t.cid || undefined, qn: 127, fnval: 4048, fnver: 0, fourk: 1, support_multi_audio: true, voice_balance: 1, drm_tech_type: 2 })
    const w = r.play_view_business_info?.user_status?.watch_progress
    subType = r.play_view_business_info?.season_info?.season_type ?? 1
    if (!r.video_info?.dash && !r.video_info?.durl?.length) throw new ApiError(-10403, '需要大会员或购买后观看')
    return { ...r.video_info, is_preview: r.play_check?.play_detail === 'PLAY_PREVIEW' ? 1 : r.video_info.is_preview, ...(w?.last_ep_id === t.epId ? { last_play_time: w.last_time, last_play_cid: t.cid } : {}) }
  }
  return api.get(A + '/x/player/wbi/playurl', { bvid: t.bvid, cid: t.cid, qn: 127, fnval: 4048, fnver: 0, fourk: 1, voice_balance: 1 }, { wbi: true })
}
function explain(e: unknown): PlayError {
  const code = e instanceof ApiError ? e.code : 0, m = e instanceof Error ? e.message : String(e)
  if (code === -101) return { title: '登录后才能看', text: '这个视频需要登录 B 站账号。', retry: true, login: true }
  if (/地区|区域/.test(m)) return { title: '你所在的地区不能看', text: '版权方没有开放这个地区的播放权限。', retry: false }
  if (code === -10403 || /会员|购买|付费/.test(m)) return { title: '需要大会员或购买', text: m === '大会员专享限制' ? '这个视频只对大会员开放。' : m, retry: true }
  if (code === 87007 || code === 87008 || /充电/.test(m)) return { title: '充电专属视频', text: '给这位 UP 主充电后才能看。', retry: true }
  if ([-404, 404, 62002, 62004, 62012, -403].includes(code)) return { title: '视频看不了了', text: code === 62004 ? '视频正在审核。' : code === 62012 ? '仅 UP 主自己可见。' : '可能已被删除，或者设成了不公开。', retry: code === -403 }
  if (e instanceof ApiError && e.blocked) return { title: '请求太频繁', text: 'B 站暂时拦下了请求，过一两分钟再试。', retry: true }
  return { title: '没能播放', text: m || '网络可能断了。', retry: true }
}
let smooth: Record<Family, boolean> | null = null, weak = false
/** 问一遍这台机器哪些编码是硬解且流畅的 */
async function capability() {
  if (smooth) return smooth
  const test = async (c: string) => { try { const r = await navigator.mediaCapabilities.decodingInfo({ type: 'media-source', video: { contentType: `video/mp4; codecs="${c}"`, width: 3840, height: 2160, bitrate: 12e6, framerate: 60 } }); return r.supported && r.smooth && r.powerEfficient } catch { return false } }
  const [hevc, avc, av1] = await Promise.all([test('hvc1.1.6.L153.90'), test('avc1.640034'), test('av01.0.13M.08')])
  weak = !hevc && !avc && !av1
  return (smooth = { hevc, avc: avc || !hevc, av1 })
}
/** 估计的总带宽（比特/秒） */
const bandwidth = () => Math.max(board.best(), getSettings().cdnRace ? board.total.bps : 0) * 8 * 0.7
export const hdrScreen = () => matchMedia('(dynamic-range: high)').matches
/** 用电池，或者 4K60 哪种编码都硬解不动：自动档不取比屏幕更大的画面。插着电、解得动就照取最高 */
const frugal = async () => weak || !((await (navigator as any).getBattery?.().catch(() => null))?.charging ?? true)
const can = (type: string) => MediaSource.isTypeSupported(type)

/** autoHdr：正在放的 HDR 是自动选的；noHdr：这个视频放 HDR 卡过，退回普通档 */
let forceAvc = false, autoHdr = false, noHdr = false, manifest = ''
const freeze = document.createElement('canvas')
freeze.style.cssText = 'pointer-events:none;display:none'
export const freezeFrame = freeze
/** 重新加载期间用最后一帧盖住，避免闪黑 */
function hold() {
  if (!video.videoWidth || video.readyState < 2) return
  freeze.width = video.videoWidth; freeze.height = video.videoHeight
  try { freeze.getContext('2d')!.drawImage(video, 0, 0); freeze.style.display = '' } catch { /* 画不出来就算了 */ }
}
const release = () => { freeze.style.display = 'none' }

async function start(g: number, at: number, play: boolean) {
  begun = false; goal(START_GOAL) // 重新加载时的缓冲不算卡顿
  const S = await loadShaka(), d = info!.dash!
  const order = forceAvc ? (['avc', 'av1', 'hevc'] as Family[]) : codecOrder(getSettings().codec, await capability())
  await statsReady
  const save = await frugal()
  if (!alive(g)) return
  const picked = useUi.getState().qn, ids = d.video.map((v) => v.id)
  // 记住的清晰度这个视频没有：用比它低一档的，而不是退回自动
  const qn = !picked || ids.includes(picked) ? picked : Math.max(0, ...ids.filter((x) => x < picked && !SPECIAL.has(x)))
  const auto = !qn && !forceAvc && !noHdr && !save && getSettings().hdr && hdrScreen() ? pickHdr(d, can, bandwidth()) : 0
  autoHdr = !!auto
  streams = pickVideos(d, order, qn || auto, can); if (save && !qn) streams = fitScreen(streams, screen.width * devicePixelRatio, screen.height * devicePixelRatio); audioStream = pickAudio(d, useUi.getState().audio, can)
  const want = qn && streams.find((s) => s.id === qn), bw = want ? want.bandwidth + (audioStream?.bandwidth ?? 0) : 0
  ui({ hires: !!d.flac?.audio, dolby: !!d.dolby?.audio?.length })
  engine!.configure({ abr: { enabled: !want, defaultBandwidthEstimate: Math.max(12e6, bandwidth()), restrictions: want ? { minBandwidth: bw - 1, maxBandwidth: bw + 1 } : { minBandwidth: 0, maxBandwidth: Infinity } } })
  warmUp(g)
  manifest = buildMpd(d.duration, streams, audioStream)
  try { await engine!.load('bilimpd://m/' + g, at || null, 'application/dash+xml') }
  catch (e: any) { if (!alive(g) || e?.code === S.util.Error.Code.LOAD_INTERRUPTED) return; return onFatal(e) }
  if (!alive(g)) return
  engine!.configure({ abr: { restrictions: { minBandwidth: 0, maxBandwidth: Infinity } } })
  applyRate(); syncPlaying()
  if (play) void video.play().catch(() => {})
}
/** 没有可信成绩就立刻并行探测；有的话等缓冲攒够了，再顺手测没测过的线路 */
function warmUp(g: number) {
  if (!getSettings().cdnRace || !streams.length) return
  const s = streams[Math.min(1, streams.length - 1)], from = 200_000
  const run = () => { const list = expand(files.get(fileOf(urlsOf(s)[0])) ?? urlsOf(s)).filter((u) => !board.fresh(new URL(u).host)); if (list.length) void probe(list, board, { from }).then(() => { say('探测完成：' + board.rank(list).slice(0, 3).map((u) => short(new URL(u).host)).join('、')); saveStats() }) }
  if (!board.best()) return run()
  // 只在播放中检查：进度事件停了它也跟着停
  const later = () => { if (!alive(g)) return video.removeEventListener('timeupdate', later); if (ahead() > 25) { video.removeEventListener('timeupdate', later); run() } }
  video.addEventListener('timeupdate', later)
}
let retried = 0
function onFatal(e: any) {
  if (!cur || !e || e.code === 7000 || e.severity === 1) return
  console.warn('shaka', e.code, e.data); say(`播放器错误 ${e.code}`)
  // 只有 1001～1003（状态码、连不上、超时）是真的网络问题；同属网络类的 1000 之类是程序错误，换线和重新取流都没用
  const net = e.code >= 1001 && e.code <= 1003
  const at = video.currentTime || useResume
  // 解码失败：换 AVC 再来一次；网络失败：先换一遍地址
  if (e.category === 3 && !forceAvc) { forceAvc = true; say('解码失败，改用 AVC'); hold(); return void start(gen, at, true) }
  const fail = () => { release(); ui({ loading: false, waiting: false, error: net ? { title: '视频数据下载失败', text: '所有线路都没连上，检查一下网络。', retry: true } : { title: '没能播放', text: `播放器出错（${e.code}）。`, retry: true } }) }
  if (net && retried++ < 2) { hold(); const g = gen; return void refresh().then(() => { if (alive(g)) void start(g, at, true) }, () => { if (alive(g)) fail() }) }
  fail()
}
let useResume = 0

/** 普通 MP4（试看片段、个别老视频） */
async function startFile(g: number, at: number, play: boolean) {
  const f = info!.durl![0], urls = [f.url, ...(f.backup_url ?? [])].map((u) => u.replace(/^http:/, 'https:'))
  await engine?.unload(false).catch(() => {}); await engine?.detach().catch(() => {})
  for (const u of urls) {
    if (!alive(g)) return
    video.src = u
    const ok = await new Promise<boolean>((r) => { const t = setTimeout(() => done(false), 8000), done = (v: boolean) => { clearTimeout(t); video.onloadedmetadata = video.onerror = null; r(v) }; video.onloadedmetadata = () => done(true); video.onerror = () => done(false) })
    if (!ok) continue
    if (!alive(g)) return
    if (at) video.currentTime = at
    applyRate(); if (play) void video.play().catch(() => {})
    return
  }
  if (alive(g)) ui({ loading: false, error: { title: '视频数据下载失败', text: '所有线路都没连上，检查一下网络。', retry: true } })
}

/** 连播、上下一个：不管"自动播放"设置，直接放 */
let force = false
async function open(t: PlayTarget, at?: number, play = getSettings().autoplay || force) {
  const g = ++gen; force = false
  beat(4)
  const same = cur?.cid === t.cid
  cur = t; info = null; forceAvc = noHdr = false; retried = 0; files.clear(); deadline = 0; useResume = 0; begun = false; goal(START_GOAL)
  if (!same) { release(); video.pause() }
  ui({ ...FRESH, loading: true, rate: useUi.getState().rate })
  session(t)
  void loadShaka(); void loadExtras(g, t)
  if (!same) await (engine && !video.src.startsWith('http') ? engine.unload(true).catch(() => {}) : null)
  try {
    await prefsReady
    const i = await fetchInfo(t)
    if (!alive(g)) return
    if (i.is_drm) throw new Error('这部影片有版权加密，只能在官方客户端里看。')
    info = i; register(i); listQualities(i); applyGain()
    const last = i.last_play_cid === t.cid || t.kind === 'pgc' ? (i.last_play_time ?? 0) / 1000 : 0, total = i.dash?.duration ?? (i.durl?.[0]?.length ?? 0) / 1000
    let from = at ?? t.start
    if (from === undefined && last > 5 && last < total - 8) { from = last; ui({ resumed: last }) }
    useResume = from ?? 0
    usePlayer.setState({ duration: total, time: from ?? 0 })
    if (i.is_preview) ui({ preview: `试看 ${fmt(total)}` })
    ui({ skips: (i.clip_info_list ?? []).filter((c) => c.end > c.start).map((c) => ({ from: c.start, to: c.end, text: /OP/.test(c.clipType) ? '跳过片头' : '跳过片尾' })) })
    if (i.dash) { if (engine && engine.getMediaElement() !== video) await engine.attach(video); await start(g, from ?? 0, play) }
    else if (i.durl?.length) await startFile(g, from ?? 0, play)
    else throw new Error('没有拿到播放地址')
  } catch (e) { if (alive(g)) { if (!(e instanceof ApiError)) console.warn('play failed', e); ui({ loading: false, error: explain(e) }) } }
}
function listQualities(i: PlayInfo) {
  const has = new Set(i.dash?.video.map((v) => v.id) ?? [])
  const list: Quality[] = (i.support_formats ?? []).filter((f) => f.quality !== 100 && (i.dash ? true : false)).map((f) => ({ qn: f.quality, label: f.new_description.replace(/ (高清|清晰|流畅|标清|准高清|超高清)$/, ''), tag: f.quality >= 112 ? '大会员' : undefined, locked: has.has(f.quality) ? undefined : f.need_login ? '登录后可看' : '大会员可看' }))
  ui({ qualities: list })
}

/** 字幕、章节、预览图：缺了不影响播放，各自失败各自算 */
async function loadExtras(g: number, t: PlayTarget) {
  const q = { aid: t.aid || undefined, bvid: t.aid ? undefined : t.bvid, cid: t.cid }
  api.get(A + '/x/player/wbi/v2', { ...q, season_id: t.seasonId, ep_id: t.epId }, { wbi: true }).then((d) => {
    if (!alive(g)) return
    const subs = (d.subtitle?.subtitles ?? []).filter((s: any) => s.type === 0 && s.subtitle_url && !/^ai-/.test(s.lan)).map((s: any) => ({ id: s.id_str, lan: s.lan, name: s.lan_doc, url: s.subtitle_url.replace(/^(https?:)?\/\//, 'https://') }))
    const ch = (d.view_points ?? []).filter((v: any) => v.type === 2 && v.to > v.from).map((v: any) => ({ from: v.from, to: v.to, title: v.content }))
    ui({ subtitles: subs, chapters: ch, subtitleId: getSettings().subtitle.on ? (subs.find((s: any) => /^zh/.test(s.lan)) ?? subs[0])?.id ?? '' : '' })
  }).catch(() => {})
  api.get(A + '/x/player/videoshot', { ...q, index: 1 }).then((d) => { if (alive(g) && d?.image?.length && d.index?.length > 2) ui({ shot: { images: d.image.map((u: string) => u.replace(/^(https?:)?\/\//, 'https://')), index: d.index, cols: d.img_x_len, rows: d.img_y_len, w: d.img_x_size, h: d.img_y_size } }) }).catch(() => {})
}

// ---------- 音量、倍速、响度 ----------
let ctx: AudioContext | null = null, gain: GainNode | null = null
/** 响度归一：把整段的平均响度拉到目标值，并保证峰值不爆 */
function applyGain() {
  const v = info?.volume, on = getSettings().loudnessNormalize
  let db = on && v && v.measured_i < 0 && v.target_i < 0 ? v.target_i - v.measured_i : 0
  if (db > 0) db = Math.max(0, Math.min(db, v!.target_tp - v!.measured_tp, 9))
  if (!ctx) { if (Math.abs(db) < 0.5) return; ctx = new AudioContext({ latencyHint: 'playback' }); gain = ctx.createGain(); ctx.createMediaElementSource(video).connect(gain).connect(ctx.destination) }
  if (!video.paused) void ctx.resume(); gain!.gain.setTargetAtTime(10 ** (db / 20), ctx.currentTime, 0.05)
}
let setT = 0
const persist = () => { clearTimeout(setT); setT = window.setTimeout(() => { const u = useUi.getState(); void setSettings({ volume: u.volume, muted: u.muted, rate: u.rate }) }, 400) }
export function setVolume(v: number, show = false) { v = Math.round(Math.min(1, Math.max(0, v)) * 100) / 100; video.volume = v; video.muted = false; ui({ volume: v, muted: false }); persist(); if (show) hud(`音量 ${Math.round(v * 100)}%`) }
export function setMuted(m: boolean, show = false) { video.muted = m; ui({ muted: m }); persist(); if (show) hud(m ? '已静音' : `音量 ${Math.round(video.volume * 100)}%`) }
export const RATES = [3, 2, 1.5, 1.25, 1, 0.75, 0.5]
function applyRate() { const u = useUi.getState(); video.defaultPlaybackRate = u.rate; video.playbackRate = u.boost ? 3 : u.rate }
export function setRate(r: number, show = false) { ui({ rate: r }); applyRate(); persist(); if (show) hud(`${r} 倍速`) }
export const stepRate = (d: 1 | -1) => { const r = useUi.getState().rate, l = [...RATES].reverse(), n = d > 0 ? l.find((x) => x > r) : [...l].reverse().find((x) => x < r); if (n) setRate(n, true) }
export function setBoost(on: boolean) { if (useUi.getState().boost === on) return; if (on && video.paused) void video.play(); ui({ boost: on }); applyRate() }
export function setFit(fit: Fit) { ui({ fit }); savePrefs() }
export function setLoop(on: boolean) { video.loop = on; ui({ loop: on }); savePrefs() }

// ---------- 播放器自己的偏好 ----------
const savePrefs = () => { const u = useUi.getState(); void window.bili.store.set('player', { loop: u.loop, audio: u.audio, fit: u.fit }) }
const prefsReady = window.bili.store.get<{ loop?: boolean; audio?: AudioPref; fit?: Fit }>('player').then((p) => {
  const s = getSettings()
  video.volume = s.volume; video.muted = s.muted; video.loop = !!p?.loop
  ui({ volume: s.volume, muted: s.muted, rate: s.rate || 1, qn: s.quality, loop: !!p?.loop, audio: p?.audio ?? 'auto', fit: p?.fit ?? 'contain' })
}, () => {})

/** 切清晰度。同一组里的档位无缝切；跨编码或 HDR/8K 需要重新加载，用最后一帧盖住 */
export function setQuality(qn: number) {
  ui({ qn }); void setSettings({ quality: qn })
  if (!info?.dash || !engine) return
  const label = qn ? useUi.getState().qualities.find((q) => q.qn === qn)?.label : '自动'
  const track = qn && streams.length > 1 ? engine.getVariantTracks().find((t) => t.originalVideoId === 'v' + qn) : null
  if (track) { engine.configure({ abr: { enabled: false } }); engine.selectVariantTrack(track, true, 6) }
  else if (!qn && streams.length > 1) engine.configure({ abr: { enabled: true } })
  else reload()
  hud(`清晰度：${label}`)
}
export function reload() { if (!info?.dash) return; hold(); void start(gen, video.currentTime, !video.paused) }
export function setAudio(a: AudioPref) { ui({ audio: a }); savePrefs(); reload() }
export const retry = () => { if (cur) void open(cur, video.currentTime > 1 ? video.currentTime : useResume || undefined, true) }

// ---------- 上报进度 ----------
let startTs = 0, played = 0, lastBeat = 0, tick = 0, maxPos = 0, session0 = 0
/** type：1 开始/恢复 0 定时 2 暂停 4 结束 */
function beat(type: 0 | 1 | 2 | 4, ended = false) {
  const t = cur
  if (!t || (!startTs && type !== 1)) return
  if (type === 1 && !startTs) { startTs = Math.floor(Date.now() / 1000); session0 = Date.now(); played = 0; maxPos = 0 }
  const at = Math.floor(video.currentTime || usePlayer.getState().time), ts = startTs
  const pos = ended ? -1 : at, real = Math.round((Date.now() - session0) / 1000), dur = Math.floor(video.duration || usePlayer.getState().duration), rp = Math.round(played), max = Math.floor(Math.max(maxPos, at)), quality = useUi.getState().playingQn
  if (type === 4) startTs = 0
  lastBeat = Date.now()
  void getMe().then((me) => {
    if (!me.isLogin) return
    const w = { w_start_ts: ts, w_mid: me.mid, w_aid: t.aid, w_dt: 2, w_realtime: real, w_played_time: pos, w_real_played_time: rp, w_video_duration: dur, w_last_play_progress_time: at }
    return api.post(A + '/x/click-interface/web/heartbeat', {
      start_ts: ts, mid: me.mid, aid: t.aid, cid: t.cid, ...(t.kind === 'pgc' ? { type: 4, sub_type: subType, epid: t.epId, sid: t.seasonId } : { type: 3, sub_type: 0 }), dt: 2, play_type: type,
      realtime: real, played_time: pos, real_played_time: rp, video_duration: dur, last_play_progress_time: at, max_play_progress_time: max, quality, outer: 0, mobi_app: 'web', device: 'web', platform: 'web',
    }, { wbi: true, params: w })
  }).catch(() => {})
}

// ---------- 媒体事件 ----------
const pos = () => { usePlayer.setState({ time: video.currentTime }) }
let lastTick = 0
function ticking(on: boolean) {
  clearInterval(tick); tick = 0
  if (!on) return
  lastTick = performance.now()
  tick = window.setInterval(() => {
    const n = performance.now()
    if (video.readyState > 2) played += (n - lastTick) / 1000
    lastTick = n; maxPos = Math.max(maxPos, video.currentTime); pos()
    if (Date.now() - lastBeat >= 15000) beat(0)
  }, 250)
}
video.addEventListener('playing', () => { release(); begun = true; ui({ loading: false, ended: false, error: null }); stall(); void ctx?.resume() })
/**
 * HDR 高光按屏幕峰值压缩。视频单独走显卡叠加层时，Chromium 把原始亮度原样交给屏幕，超过屏幕峰值的部分会糊成一片白
 * （实测 1971 尼特，屏幕只有 553）；和界面一起合成时，它才按 Windows 里的屏幕峰值（HDR 校准的结果）压缩。
 * dynamic-range-limit 对叠加层无效，所以给 HDR 视频转一个看不出来的角度，让它走合成。普通视频不动，RTX 视频增强要靠叠加层。
 */
function fitPeak() {
  let hdr = false
  try { const f = new VideoFrame(video); hdr = /^(pq|hlg|smpte2084|arib-std-b67)$/.test(f.colorSpace.transfer ?? ''); f.close() } catch { /* 还没有画面，按普通视频处理 */ }
  video.style.rotate = hdr ? '.001deg' : ''
}
video.addEventListener('loadeddata', () => { fitPeak(); release(); ui({ loading: false, ratio: video.videoWidth / video.videoHeight || 16 / 9 }); stall() })
video.addEventListener('resize', () => { if (video.videoWidth) ui({ ratio: video.videoWidth / video.videoHeight }) })
video.addEventListener('waiting', () => ui({ waiting: true }))
video.addEventListener('canplay', stall)
video.addEventListener('seeking', () => { soughtAt = performance.now(); if (begun) goal(1) })
video.addEventListener('seeked', () => { pos(); stall(); position() })
video.addEventListener('ratechange', () => position())
video.addEventListener('durationchange', () => { if (Number.isFinite(video.duration)) usePlayer.setState({ duration: video.duration }) })
let restT = 0
video.addEventListener('play', () => { clearTimeout(restT); void ctx?.resume(); usePlayer.setState({ playing: true }); ui({ ended: false }); ticking(true); beat(1); if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing' })
video.addEventListener('pause', () => { usePlayer.setState({ playing: false }); ticking(false); restT = window.setTimeout(() => void ctx?.suspend(), 1500); if (!cur) return; pos(); if (!video.ended && video.readyState) beat(2); navigator.mediaSession.playbackState = 'paused' })
video.addEventListener('ended', () => { beat(4, true); ui({ ended: true, waiting: false }); if (getSettings().autoNext) void go('next', true) })
video.addEventListener('enterpictureinpicture', () => ui({ pip: true }))
video.addEventListener('leavepictureinpicture', () => ui({ pip: false }))

let stepping = false
/** 上一个 / 下一个。播放页开着时，页面跟着换，但不新增历史 */
export async function go(dir: 'next' | 'prev', auto = false) {
  const f = cur?.[dir]
  if (!f || stepping) return
  stepping = true
  try {
    const from = cur, t = await f()
    if (!t) { if (!auto) toast(dir === 'next' ? '后面没有了' : '前面没有了'); return }
    if (cur !== from && cur?.cid !== from?.cid) return
    force = true; player.play(t); force = false
    ;(nav.replace as any)(t.route.name, t.route.params)
  } catch (e) { if (!auto) toastError(e) } finally { stepping = false }
}

// ---------- 系统媒体控制 ----------
function session(t: PlayTarget) {
  const m = navigator.mediaSession
  m.metadata = new MediaMetadata({ title: t.title, artist: t.author ?? '', artwork: t.cover ? [{ src: img(t.cover, 512, 512), sizes: '512x512' }] : [] })
  const set = (a: MediaSessionAction, f: MediaSessionActionHandler | null) => { try { m.setActionHandler(a, f) } catch { /* 不支持的动作 */ } }
  set('play', () => void video.play()); set('pause', () => video.pause()); set('stop', () => video.pause())
  set('seekbackward', (d) => seek(video.currentTime - (d.seekOffset ?? 10))); set('seekforward', (d) => seek(video.currentTime + (d.seekOffset ?? 10))); set('seekto', (d) => seek(d.seekTime ?? 0))
  set('nexttrack', t.next ? () => void go('next') : null); set('previoustrack', t.prev ? () => void go('prev') : null)
}
function position() { const d = video.duration; if (Number.isFinite(d) && d > 0) try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(d, video.currentTime), playbackRate: video.playbackRate }) } catch { /* 切换瞬间数值可能不合法 */ } }

export function seek(sec: number) {
  const d = usePlayer.getState().duration || video.duration || 0, t = Math.max(0, Math.min(sec, Math.max(0, d - 0.3)))
  video.currentTime = t; usePlayer.setState({ time: t }); ui({ ended: false })
}
/** 一帧的时长 */
export const frame = () => { const s = streams.find((x) => x.id === useUi.getState().playingQn) ?? streams[0], f = parseFloat(s?.frameRate ?? s?.frame_rate ?? ''); return 1 / (f > 0 ? f : 30) }
export const toggle = () => { if (useUi.getState().ended) { seek(0); void video.play() } else if (video.paused) void video.play().catch(() => {}); else video.pause() }
export async function pip() { try { if (document.pictureInPictureElement) await document.exitPictureInPicture(); else await video.requestPictureInPicture() } catch { toast('现在开不了画中画', { bad: true }) } }

/** 截图：先放进剪贴板，再给个保存的机会 */
export async function capture() {
  if (!video.videoWidth) return
  const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight
  c.getContext('2d')!.drawImage(video, 0, 0)
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
  if (!blob) return toastError('截图失败')
  const save = () => { const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = `${(cur?.title ?? '截图').replace(/[\\/:*?"<>|]/g, '_')} ${fmt(video.currentTime).replace(/:/g, '.')}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60e3) }
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('截图已复制', { action: { label: '存成文件', onClick: save } }) }
  catch { toast('没能放进剪贴板', { action: { label: '存成文件', onClick: save } }) }
}

// ---------- 接到契约上 ----------
let started = false
export function boot() {
  if (started) return
  started = true
  playerCommands.current = { seek, toggle, pause: () => video.pause(), capture }
  usePlayer.subscribe((s, p) => {
    if (s.target === p.target) return
    ui({ stale: false })
    const t = s.target
    if (!t) { gen++; beat(4); cur = null; info = null; video.pause(); release(); navigator.mediaSession.metadata = null; void engine?.unload(false).catch(() => {}); ui({ ...FRESH }); return }
    if (cur?.cid === t.cid) { cur = t; session(t); return }
    void open(t)
  })
  const t = usePlayer.getState().target
  if (t) void open(t)
  requestIdleCallback(() => void loadShaka().catch(() => {}), { timeout: 4000 })
  addEventListener('pagehide', () => beat(4))
  let last = getSettings()
  window.bili.on('settings', () => {
    const s = getSettings()
    if (s.loudnessNormalize !== last.loudnessNormalize) applyGain()
    if (s.codec !== last.codec || (s.hdr !== last.hdr && !useUi.getState().qn)) { forceAvc = false; reload() }
    last = s
  })
}
