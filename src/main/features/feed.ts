/** 首页推荐：手机端推荐为主，没有授权或接口不可用时用网页推荐。 */
import { BrowserWindow, app, safeStorage, session } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import type { QrPoll } from '@shared/ipc'
import type { Feature } from '../feature'
import { BRIDGE, READONLY, dataDir, emit, log, readJson, writeJson } from '../context'
import { isIdle } from '../idle'
import { apiData, cookie, request } from '../api'
import { DEFAULT_FILTER, addBlock, appFeedParams, fromApp, fromWeb, makeFilter, normalizeFilter, removeBlock, signed, type BlockRequest, type FeedCard, type FeedFilter, type FeedPage, type FeedStatus, type VideoTags } from './_feed-core'
import { decode, isSyncRule, itemsOf, merge, patchItems, push, type SyncRule, type SyncState } from './_block-sync'

const SERVE_MIN = 6 // 攒够这么多就先给界面
const PREFILL = 100 // 再多会触发详情接口限流；没看完的会留到下次启动
const BUDGET_MS = 12_000
const PAUSE_MS = 10 * 60e3
const SEEN_MAX = 6000
const CACHE_HOURS = 8
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const legacy = (name: string) => path.join(app.getPath('appData'), 'bilibili', 'bilineo', name)

// ---------- 过滤配置 ----------
const filterFile = () => path.join(dataDir(), 'feed-filter.json')
let filter: FeedFilter, rules: ReturnType<typeof makeFilter>
function saveFilter(f: FeedFilter) {
  filter = f; rules = makeFilter(f)
  writeJson(filterFile(), f)
  buffer = buffer.filter((c) => !rules.blocked(c) && rules.good(c))
  emit('feed:hidden', hidden())
}

// ---------- 屏蔽跟着账号走：存进账号的弹幕屏蔽词，规则见 _block-sync.ts ----------
const DM = 'https://api.bilibili.com/x/dm/filter/user'
/** bases：每个账号上次同步完，账号里有哪些 */
interface SyncFile { mid?: string; bases: Record<string, string[]> }
const syncFile = () => path.join(dataDir(), 'feed-sync.json')
let syncing: SyncState = { state: 'off' }, syncTimer: NodeJS.Timeout | null = null, syncBusy = false, syncAgain = false
const setSync = (s: SyncState) => { syncing = s; emit('feed:sync', s) }
/** 本机改了屏蔽、刚启动、换账号、隔了一阵又回到窗口时调用；连着来的并成一次 */
function syncSoon(ms = 2000) { if (syncTimer) clearTimeout(syncTimer); syncTimer = setTimeout(() => { syncTimer = null; void syncNow() }, ms) }
let syncTries = 0, syncFails = 0
async function syncNow(): Promise<SyncState> {
  if (READONLY) return syncing
  if (syncBusy) { syncAgain = true; return syncing }
  syncBusy = true
  try {
    const mid = await cookie('DedeUserID')
    if (!mid) { setSync({ state: 'off' }); return syncing }
    setSync({ ...syncing, state: 'busy' })
    const same = async () => { if (mid !== await cookie('DedeUserID')) { syncAgain = true; throw new Error('换了账号') } }
    const file: SyncFile = { bases: {}, ...readJson<SyncFile>(syncFile()) }
    if (file.mid && file.mid !== mid) { // 换了账号：各用各的屏蔽，质量门槛共用。先换再联网，断网时新加的也不会记到上一个人头上
      const spare = (m: string) => path.join(dataDir(), `feed-filter.${m}.json`), mine = readJson(spare(mid))
      writeJson(spare(file.mid), filter)
      saveFilter(patchItems(patchItems(filter, new Map(), itemsOf(filter).keys()), mine ? itemsOf(normalizeFilter(mine)) : new Map(), []))
      if (!mine) delete file.bases[mid]
    }
    if (file.mid !== mid) { file.mid = mid; writeJson(syncFile(), file) }
    const list = async () => { const r = ((await apiData<{ rule: SyncRule[] | null }>({ url: DM }))?.rule ?? []).filter(isSyncRule); await same(); return r }
    const write = async (url: string, form: Record<string, unknown>) => { await same(); const d = await apiData<{ id?: number } | null>({ url, method: 'POST', form }); await sleep(700); return d }
    const rules = await list()
    // 合并到存盘之间没有等待，用户正在改的不会被盖掉
    const m = merge(itemsOf(filter), rules, new Set(file.bases[mid]))
    if (m.add.size || m.del.length) saveFilter(patchItems(filter, m.add, m.del))
    // 先记下账号带来的，后面断了也知道哪些是两边都有的
    const save = (keys: string[]) => { file.bases[mid] = keys; writeJson(syncFile(), file) }
    save([...decode(rules).keys()])
    const r = await push(m.want, rules, { list, add: async (filter) => (await write(DM + '/add', { type: 1, filter }))?.id, del: async (x) => { await write(DM + '/del', { ids: x.id }) } })
    save(r.base)
    if (r.wrote || r.removed || m.add.size || m.del.length) log('feed: 屏蔽已和账号同步', { 写入: r.wrote, 删除: r.removed, 账号带来: m.add.size, 账号取消: m.del.length, 共: m.want.size, 账号里有: r.base.length })
    if (r.error) throw r.error
    if (r.retry && ++syncTries < 3) syncAgain = true; else if (!r.retry) syncTries = 0
    syncFails = 0
    setSync({ state: 'ok', at: Date.now() })
  } catch (e: any) {
    log('feed: 屏蔽同步失败', String(e?.code ?? ''), String(e?.message ?? e))
    setSync({ state: 'error', at: Date.now(), message: String(e?.message ?? e) })
    // 断网、被限流多半过会儿就好：隔 1、2、4、8 分钟各再试一次，之后等回到窗口或下次启动
    if (!syncAgain && syncFails < 4) syncSoon(60e3 * 2 ** syncFails++)
  } finally { syncBusy = false; if (syncAgain) { syncAgain = false; syncSoon() } }
  return syncing
}

// ---------- App 授权：只留在主进程，加密后放在界面读不到的位置 ----------
interface Auth { accessKey?: string; refreshToken?: string; expiresAt?: number; mid?: number }
const authFile = () => path.join(app.getPath('userData'), 'feed-auth.json')
let auth: Auth = {}
async function loadAuth() {
  const saved = readJson<{ sealed?: string }>(authFile())
  if (!saved) { // 首次运行：接管旧客户端里存的授权
    const old = readJson<Auth & { enabled?: boolean }>(legacy('app-feed.json'))
    if (old?.accessKey && old.enabled !== false) await saveAuth({ accessKey: old.accessKey, refreshToken: old.refreshToken, expiresAt: old.expiresAt, mid: old.mid })
    return
  }
  if (saved.sealed) try { auth = JSON.parse((await safeStorage.decryptStringAsync(Buffer.from(saved.sealed, 'base64'))).result) } catch { log('feed: 授权解密失败，需要重新扫码') }
}
async function saveAuth(a: Auth) {
  auth = a
  writeJson(authFile(), a.accessKey ? { sealed: (await safeStorage.encryptStringAsync(JSON.stringify(a))).toString('base64') } : {})
}
const authState = (): FeedStatus['auth'] => (!auth.accessKey ? 'none' : auth.expiresAt && Date.now() >= auth.expiresAt ? 'expired' : 'ok')

/** 不带网页登录信息的请求。只读桥下 GET 交给 request()，写操作照样拦截。 */
async function appCall(url: string, body?: URLSearchParams): Promise<any> {
  if (body && READONLY) return { code: -9999, message: '测试模式：写操作已拦截' }
  if (BRIDGE) { const r = await request({ url, timeout: 8000 }); if (r.error) throw new Error('request failed'); return r.body }
  const r = await session.defaultSession.fetch(url, { method: body ? 'POST' : 'GET', body: body?.toString(), headers: body ? { 'content-type': 'application/x-www-form-urlencoded' } : undefined, credentials: 'omit', signal: AbortSignal.timeout(8000) })
  return r.json().catch(() => null)
}

// ---------- 取流 ----------
const foreground = () => !isIdle() && !!BrowserWindow.getFocusedWindow()
const seen = new Set<number>()
let buffer: FeedCard[] = []
let appPausedUntil = 0
let appOffset = 1
let webIdx = 0
const isBlocked = (code: number) => code === -412 || code === -352 || code === 412
const status = (): FeedStatus => { const a = authState(), paused = appPausedUntil > Date.now() ? appPausedUntil : 0; return { source: a === 'ok' && !paused ? 'app' : 'web', auth: a, pausedUntil: paused } }

async function appRound(parallel: number): Promise<FeedCard[]> {
  const base = Math.floor(Date.now() / 1000)
  const rs = await Promise.all(Array.from({ length: parallel }, () => appCall('https://app.bilibili.com/x/v2/feed/index?' + appFeedParams(auth.accessKey!, base + 100 * appOffset++)).catch(() => undefined)))
  const ok = rs.filter((r) => r?.code === 0)
  if (!ok.length) {
    const code = Number(rs.find((r) => r)?.code ?? 0)
    if ([-101, -2, -111, -663].includes(code)) { await saveAuth({}); log('feed: App 授权失效') }
    // 空响应多半是风控页，歇久一点；断网只歇一分钟
    else { appPausedUntil = Date.now() + (isBlocked(code) || rs.some((r) => r === null) ? PAUSE_MS : 60e3); log('feed: App 推荐不可用，改用网页推荐', code) }
    return []
  }
  return ok.flatMap((r) => (r.data?.items ?? []).map(fromApp)).filter((c): c is FeedCard => !!c)
}
async function webRound(parallel: number): Promise<FeedCard[]> {
  const rs = await Promise.all(Array.from({ length: parallel }, () => {
    const n = ++webIdx
    return request({ url: 'https://api.bilibili.com/x/web-interface/wbi/index/top/feed/rcmd', wbi: true, params: { web_location: 1430650, ps: 12, fresh_type: n === 1 ? 0 : 4, fresh_idx: n, fresh_idx_1h: n, fetch_row: n * 3 - 2, brush: n, feed_version: 'V8', homepage_ver: 1, y_num: 5, last_y_num: 5 } })
  }))
  const ok = rs.filter((r) => (r.body as any)?.code === 0)
  if (!ok.length) { const b = rs[0].body as any; throw new Error(rs[0].error ?? (isBlocked(b?.code ?? rs[0].status) ? '操作太频繁，B 站暂时拦截了请求' : b?.message ?? '推荐加载失败')) }
  return ok.flatMap((r) => ((r.body as any).data?.item ?? []).map(fromWeb)).filter((c): c is FeedCard => !!c)
}

// ---------- 逐个补点赞、发布时间和完整标签 ----------
interface Detail { like: number; view: number; pubdate: number; zones: string[]; tags: string[]; owner: { mid: number; name: string } | null }
const details = new Map<string, Detail | null>()
let detailPausedUntil = 0
async function detail(bvid: string): Promise<Detail | null> {
  if (details.has(bvid)) return details.get(bvid)!
  if (Date.now() < detailPausedUntil) return null
  const r = await request({ url: 'https://api.bilibili.com/x/web-interface/wbi/view/detail', params: { bvid }, wbi: true, timeout: 6000 })
  const b = r.body as any
  if (!r.error && (!b || isBlocked(b.code))) { if (Date.now() >= detailPausedUntil) log('feed: 详情接口被限流，暂停 10 分钟'); detailPausedUntil = Date.now() + PAUSE_MS; return null }
  if (r.error) return null
  const V = b.code === 0 ? b.data?.View : null
  const d: Detail | null = V?.stat ? { like: Number(V.stat.like) || 0, view: Number(V.stat.view) || 0, pubdate: Number(V.pubdate) || 0, zones: [...new Set<string>([V.tname_v2, V.tname].filter(Boolean))], tags: (b.data.Tags ?? []).map((t: any) => t.tag_name).filter(Boolean), owner: V.owner ? { mid: V.owner.mid, name: V.owner.name } : null } : null
  details.set(bvid, d)
  if (details.size > 5000) details.delete(details.keys().next().value!)
  return d
}
async function enrich(cards: FeedCard[]) {
  const queue = [...cards]
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let c; (c = queue.shift());) {
      const d = await detail(c.bvid)
      if (!d) continue
      c.like = d.like; c.view = d.view || c.view
      if (d.pubdate) { c.pubdate = d.pubdate; c.ageH = (Date.now() / 1000 - d.pubdate) / 3600 }
      c.tags = [...new Set([...c.tags, ...d.zones, ...d.tags])]
    }
  }))
  return cards
}

async function fetchRaw(parallel: number): Promise<FeedCard[]> {
  const raw = status().source === 'app' ? await appRound(parallel) : []
  return status().source === 'web' ? raw.concat(await webRound(Math.min(2, parallel))) : raw
}
/** 前台等着要的时候，补数据的同时先取好下一轮 */
let warm: Promise<FeedCard[]> | null = null
/** 一轮：取流 → 去重 → 预筛 → 补数据 → 正式过滤 → 进缓冲。返回新增数量 */
async function round(parallel: number): Promise<number> {
  const early = warm; warm = null
  const got = early ? await early : []
  const raw = got.length ? got : await fetchRaw(parallel)
  if (seen.size > SEEN_MAX) seen.clear()
  const fresh = raw.filter((c) => !seen.has(c.aid) && seen.add(c.aid) && !rules.blocked(c) && rules.good(c, true))
  if (parallel > 4 && foreground()) warm = fetchRaw(parallel).catch(() => [])
  const kept = (await enrich(fresh)).filter((c) => !rules.blocked(c) && rules.good(c))
  buffer.push(...kept)
  saveCache()
  return kept.length
}

// 取流串行，避免两个调用者拿到同一批
let chain: Promise<unknown> = Promise.resolve()
const lock = <T>(fn: () => Promise<T>): Promise<T> => { const p = chain.then(fn); chain = p.catch(() => {}); return p }

const delivered = new Map<string, FeedCard>()
const hidden = () => [...delivered.values()].filter((c) => rules.blocked(c)).map((c) => c.bvid)
function take(n: number): FeedPage {
  const items = buffer.splice(0, n)
  for (const c of items) delivered.set(c.bvid, c)
  while (delivered.size > 3000) delivered.delete(delivered.keys().next().value!)
  saveCache(); prefill()
  return { items, status: status() }
}
async function next(n: number): Promise<FeedPage> {
  await ready
  n = Math.min(60, Math.max(1, Math.floor(n) || 24))
  const min = Math.min(n, SERVE_MIN)
  if (buffer.length >= min) return take(n)
  return lock(async () => {
    const t0 = Date.now()
    while (buffer.length < min && Date.now() - t0 < BUDGET_MS) await round(6).catch((e) => { if (!buffer.length) throw e; return 0 })
    if (!buffer.length) throw new Error('这一轮没有符合条件的视频，可以稍后再试，或在设置里放宽推荐过滤')
    return take(n)
  })
}
/** 后台预取：一次只跑一轮，前台请求最多等一轮；只在有窗口在前台时做，边打游戏边放视频时也不取 */
let prefilling = false
async function prefill() {
  if (prefilling) return
  prefilling = true
  try {
    for (let dry = 0; buffer.length < PREFILL && dry < 3 && foreground();) { dry = (await lock(() => round(4))) ? 0 : dry + 1; await sleep(1500) }
  } catch { /* 前台取的时候会报错 */ } finally { prefilling = false }
}

// ---------- 没看到的卡片留到下次启动，打开就有内容 ----------
const cacheFile = () => path.join(dataDir(), 'feed-cache.json')
let cacheTimer: NodeJS.Timeout | null = null
function saveCache() { cacheTimer ??= setTimeout(() => { cacheTimer = null; writeJson(cacheFile(), { at: Date.now(), items: buffer }) }, 1500) }
function loadCache() {
  const c = readJson<{ at: number; items: FeedCard[] }>(cacheFile())
  if (!c || Date.now() - c.at > CACHE_HOURS * 3600e3) return
  buffer = c.items.filter((x) => !rules.blocked(x) && rules.good(x))
  for (const x of buffer) seen.add(x.aid)
}

const PASSPORT = 'https://passport.bilibili.com/x/passport-tv-login/qrcode/'
let ready: Promise<void>

export default {
  name: 'feed',
  setup({ handle }) {
    const own = readJson(filterFile())
    filter = normalizeFilter(own ?? readJson(legacy('app-feed-filter.json')))
    rules = makeFilter(filter)
    // 配置读不出来时本机几乎是空的，别当成用户取消了全部屏蔽：忘掉上次同步的结果，只合并不删
    if (!own) { writeJson(filterFile(), filter); const old = readJson<SyncFile>(syncFile()); if (old) writeJson(syncFile(), { ...old, bases: {} }) }
    loadCache()
    ready = loadAuth().catch((e) => log('feed auth', e))

    handle('next', next)
    handle('status', async () => { await ready; return status() })
    /** 换账号后丢掉上一个人的推荐 */
    handle('reset', () => { syncSoon(500); return lock(async () => { buffer = []; warm = null; saveCache() }) })
    handle('syncState', () => syncing)
    handle('syncNow', syncNow)
    syncSoon(8000)
    handle('tags', async (bvid: string): Promise<VideoTags> => {
      const d = await detail(bvid), c = delivered.get(bvid), zones = new Set(d?.zones)
      const names = [...new Set([...(c?.tags ?? []).filter((t) => !zones.has(t)), ...(d?.tags ?? []).filter((t) => !zones.has(t))])]
      return { tags: [...names.map((name) => ({ name, kind: 'tag' as const })), ...[...zones].map((name) => ({ name, kind: 'zone' as const }))], owner: d?.owner ?? (c?.author ? { mid: c.author.mid, name: c.author.name } : null) }
    })
    handle('filter', () => filter)
    handle('setFilter', (patch: Partial<FeedFilter>) => { saveFilter(normalizeFilter({ ...filter, ...patch })); return filter })
    handle('resetQuality', () => { const { minView, qualityMinView, qualityMinViewAfter24h, qualityMinLikeRatio } = DEFAULT_FILTER; saveFilter({ ...filter, minView, qualityMinView, qualityMinViewAfter24h, qualityMinLikeRatio }); return filter })
    handle('block', (q: BlockRequest) => { const r = addBlock(filter, q); saveFilter(r.filter); syncSoon(); return r.added })
    handle('unblock', (q: BlockRequest) => { saveFilter(removeBlock(filter, q)); syncSoon(); return filter })

    handle('qrStart', async () => {
      const r = await appCall(PASSPORT + 'auth_code', signed({ local_id: 0, ts: 0 }))
      if (r?.code !== 0 || !r.data?.url) throw new Error(r?.message ?? '获取二维码失败')
      return { url: r.data.url as string, key: r.data.auth_code as string }
    })
    handle('qrPoll', async (key: string): Promise<QrPoll> => {
      const r = await appCall(PASSPORT + 'poll', signed({ auth_code: key, local_id: 0, ts: 0 })).catch(() => null)
      if (r?.code === 0 && r.data?.access_token) {
        const d = r.data
        await saveAuth({ accessKey: d.access_token, refreshToken: d.refresh_token, expiresAt: Date.now() + (Number(d.expires_in) || 15552000) * 1000, mid: Number(d.mid ?? d.token_info?.mid) || 0 })
        appPausedUntil = 0; buffer = []; warm = null
        emit('feed:status', status())
        return { state: 'done' }
      }
      const state = ({ 86039: 'waiting', 86090: 'scanned', 86038: 'expired' } as const)[r?.code as 86039]
      return state ? { state } : { state: 'error', message: r?.message ?? '网络错误' }
    })
    handle('appOff', async () => { await saveAuth({}); buffer = []; warm = null; emit('feed:status', status()); return status() })
    app.on('browser-window-focus', () => {
      if (delivered.size) setTimeout(() => void prefill(), 1000)
      if (syncing.at && Date.now() - syncing.at > 10 * 60e3) syncSoon()
    }) // 从让路中回来，补足缓冲
    app.on('before-quit', () => { if (cacheTimer) { clearTimeout(cacheTimer); try { fs.mkdirSync(dataDir(), { recursive: true }); writeJson(cacheFile(), { at: Date.now(), items: buffer }) } catch {} } })
  },
} satisfies Feature
