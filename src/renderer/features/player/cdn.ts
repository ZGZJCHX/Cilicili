/**
 * 镜像换线。海外访问时 B 站分配的节点经常很慢或中途卡死，而所有 upos 镜像都认同一条签名路径，所以：
 *  1. 每个分片都去"最近最快"的镜像取（成绩写盘，下次启动直接用）；没有成绩时并行探测一轮；
 *  2. 取的过程中盯着：没响应、停住、或者照现在的速度跑不赢剩余缓冲，就从已收到的位置在另一条线路续传，
 *     两条同时跑，谁快留谁。已经下到的字节不浪费，播放器完全无感。
 *  3. 大分片切成小块，多条连接同时下（fetchParallel）。CDN 按连接限速，海外实测 16 条比 1 条快 7 倍；每一块仍走 1、2 的换线。
 * 这个文件不依赖播放器和页面，方便单测。
 */
export const MIRRORS = ['mirrorcosov', 'mirrorbos', 'mirror08c', 'mirrorhw', 'mirrorcos', 'mirrorcosb', 'mirroralib'].map((x) => `upos-sz-${x}.bilivideo.com`)
const isUpos = (h: string) => /^upos-[a-z0-9-]+\.bilivideo\.com$/i.test(h)
const hostOf = (u: string) => new URL(u).host
/** 接口给的地址 + 同签名可用的其他镜像，每个主机只留一条 */
export function expand(urls: string[]): string[] {
  const out = new Map<string, string>()
  for (const u of urls) if (!out.has(hostOf(u))) out.set(hostOf(u), u)
  const seed = urls.find((u) => isUpos(hostOf(u)))
  if (seed) for (const m of MIRRORS) if (!out.has(m)) { const u = new URL(seed); u.host = m; out.set(m, u.href) }
  return [...out.values()]
}

export interface HostStat { /** 字节/秒，指数平均 */ bps: number; /** 首字节毫秒 */ ttfb: number; at: number; badUntil: number }
export type Stats = Record<string, HostStat>
/** 线路成绩单 */
export class Scoreboard {
  stats: Stats = {}
  /** 多条连接一起下时的总速度，字节/秒；自动清晰度和要不要上 HDR 看它，不看单条连接 */ total = { bps: 0, at: 0 }
  recordTotal(bps: number) { const t = this.total; t.bps = t.bps && this.now() - t.at < 3600e3 ? t.bps * 0.6 + bps * 0.4 : bps; t.at = this.now() }
  /** 每条线路最近一次完整取到数据的时间 */ private okAt = new Map<string, number>()
  /** 多条连接同时跑时，个别连接卡住不代表线路坏了 */
  healthy(h: string) { return this.now() - (this.okAt.get(h) ?? 0) < 3000 }
  constructor(private now = () => Date.now()) {}
  load(s: Stats | null) { if (s) this.stats = { ...s, ...this.stats } }
  private of(h: string) { return (this.stats[h] ??= { bps: 0, ttfb: 0, at: 0, badUntil: 0 }) }
  /** null = 没测过。旧成绩逐渐打折，让曾经慢的线路过一阵有机会翻身 */
  score(h: string): number | null {
    const s = this.stats[h]
    if (!s) return null
    if (s.badUntil > this.now()) return -1
    if (!s.bps || this.now() - s.at > 6 * 3600e3) return null
    return s.bps * Math.max(0.3, 1 - ((this.now() - s.at) / 60000) * 0.02)
  }
  fresh(h: string) { const s = this.stats[h]; return !!s && (s.badUntil > this.now() || (s.bps > 0 && this.now() - s.at < 20 * 60e3)) }
  record(h: string, bytes: number, ms: number) {
    ms = Math.max(ms, 1); this.okAt.set(h, this.now())
    if (bytes < 96 * 1024) return // 太小的只能说明延迟
    const s = this.of(h), v = bytes / (ms / 1000)
    if (bytes < 512 * 1024 && s.bps > 1 && this.fresh(h)) return // 小分片受延迟拖累，不覆盖已有的好成绩
    s.bps = s.bps && this.now() - s.at < 3600e3 ? s.bps * 0.6 + v * 0.4 : v; s.at = this.now()
  }
  ttfb(h: string, ms: number) { const s = this.of(h); s.ttfb = s.ttfb ? s.ttfb * 0.6 + ms * 0.4 : ms }
  /** 被换掉的线路：按实际速度重罚，下个分片不再先选它 */
  punish(h: string, bps: number) { if (this.healthy(h)) return; const s = this.of(h); s.bps = Math.max(1, Math.min(s.bps || Infinity, bps)); s.at = this.now() }
  ban(h: string, ms: number) { if (ms <= 60e3 && this.healthy(h)) return; this.of(h).badUntil = this.now() + ms }
  /** 所有线路同时连不上，是自己断网，不是线路的错：短期封禁作废（403 之类的长封禁保留） */
  forgive() { const t = this.now(); for (const s of Object.values(this.stats)) if (s.badUntil <= t + 60e3) s.badUntil = 0 }
  /** 好的在前：有成绩的按速度，没成绩的按首字节，PCDN 垫底，封禁的只在没别的可用时才留 */
  rank(urls: string[]): string[] {
    const pcdn = (u: string) => /mcdn|:\d+$/.test(hostOf(u)) || /szbdyd/.test(u)
    const key = (u: string) => { const h = hostOf(u), v = this.score(h); return v === null ? (pcdn(u) ? 0 : 1 / (this.stats[h]?.ttfb || 5000)) : v }
    const ok = urls.filter((u) => this.score(hostOf(u)) !== -1)
    return (ok.length ? ok : urls).map((u, i) => ({ u, k: key(u), i })).sort((a, b) => b.k - a.k || a.i - b.i).map((x) => x.u)
  }
  best() { return Math.max(0, ...Object.keys(this.stats).map((h) => this.score(h) ?? 0)) }
}

/** 所有线路都返回 403：签名过期，需要重新取流 */
export class ExpiredError extends Error { constructor() { super('播放地址过期') } }
/** 一条线路都没有应答：多半是本机断网 */
export class OfflineError extends Error { constructor() { super('所有线路都连不上') } }
export interface Job {
  urls: string[]
  start: number; end: number
  board: Scoreboard
  /** 还能播多少秒；暂停时给大一点 */
  ahead(): number
  /** false = 用户关掉了换线：只在出错或停死时才换 */
  race: boolean
  signal?: AbortSignal
  onProgress?(ms: number, bytes: number, remaining: number): void
  log?(s: string): void
  fetch?: typeof fetch
  /** 指定先用哪条线路 */ first?: string
}
interface Attempt { url: string; host: string; from: number; pos: number; t0: number; first: number; last: number; ctl: AbortController; live: boolean }
const SMALL = 64 * 1024, TICK = 150, MAX_TRIES = 7

/** 取 [start, end]（含两端）。中途随时可能换线，结果总是完整的一段 */
export function fetchRange(job: Job): Promise<{ data: ArrayBuffer; host: string }> {
  const { board, start, end } = job, total = end - start + 1, doFetch = job.fetch ?? fetch, now = () => performance.now()
  const buf = new Uint8Array(total), all: Attempt[] = [], ranked = board.rank(job.urls)
  // 指定了线路的：先用它，卡住时先在同一条线路上重连一次，再换别的
  const untried = job.first ? [job.first, job.first, ...ranked.filter((u) => u !== job.first)] : ranked
  const statuses: number[] = []
  let settled = false, reported = 0, reportAt = now(), lastSwitch = 0
  return new Promise((resolve, reject) => {
    const live = () => all.filter((a) => a.live)
    // 每条线路都从"已覆盖的最前沿"接着下，所以 [0, 最大 pos) 永远是完整的
    const front = () => all.reduce((m, a) => Math.max(m, a.pos), 0)
    const rate = (a: Attempt) => (a.first ? (a.pos - a.from) / Math.max(0.05, (now() - a.first) / 1000) : 0)
    const finish = (f: () => void) => { if (settled) return; settled = true; clearInterval(timer); job.signal?.removeEventListener('abort', onAbort); for (const a of live()) { a.live = false; a.ctl.abort() } f() }
    const onAbort = () => finish(() => reject(new DOMException('aborted', 'AbortError')))
    const report = (force = false) => { const t = now(), f = front(); if (f > reported && (force || t - reportAt > 100)) { job.onProgress?.(t - reportAt, f - reported, total - f); reported = f; reportAt = t } }
    const drop = (a: Attempt, why: string) => { a.live = false; a.ctl.abort(); board.punish(a.host, rate(a)); job.log?.(`弃用 ${short(a.host)}：${why}`) }

    function launch(): boolean {
      // 同一条线路重连只在它确实还在出数据时才有意义
      const last = all[all.length - 1]?.host
      while (untried.length > 1 && last && hostOf(untried[0]) === last && !board.healthy(last)) untried.shift()
      const url = untried.shift()
      if (!url || all.length >= MAX_TRIES) return false
      const a: Attempt = { url, host: hostOf(url), from: front(), pos: front(), t0: now(), first: 0, last: now(), ctl: new AbortController(), live: true }
      all.push(a); lastSwitch = a.t0
      void run(a)
      return true
    }
    async function run(a: Attempt) {
      try {
        const r = await doFetch(a.url, { headers: { Range: `bytes=${start + a.from}-${end}` }, signal: a.ctl.signal, cache: 'no-store', credentials: 'omit' })
        if (!(r.status === 206 || (r.status === 200 && start + a.from === 0)) || !r.body) { statuses.push(r.status); board.ban(a.host, r.status === 403 ? 10 * 60e3 : 5 * 60e3); throw new Error('HTTP ' + r.status) }
        const reader = r.body.getReader()
        for (;;) {
          const { done, value } = await reader.read()
          if (settled || !a.live) return
          if (done) break
          a.last = now()
          if (!a.first) { a.first = a.last; board.ttfb(a.host, a.first - a.t0) }
          const chunk = value.length > total - a.pos ? value.subarray(0, total - a.pos) : value
          buf.set(chunk, a.pos); a.pos += chunk.length
          report()
          if (a.pos >= total) break
        }
        if (a.pos < total) throw new Error('连接中断')
        board.record(a.host, a.pos - a.from, now() - a.t0)
        report(true)
        finish(() => resolve({ data: buf.buffer, host: a.host }))
      } catch (e) {
        if (settled || !a.live) return
        a.live = false
        if (!statuses.length || !/^HTTP/.test((e as Error).message)) board.ban(a.host, a.first ? 5e3 : 60e3) // 已经在传、偶尔断一次的，很快还可以再用
        job.log?.(`${short(a.host)} 失败：${(e as Error).message}`)
        if (!live().length && !launch()) finish(() => reject(statuses.length === all.length && statuses.every((s) => s === 403) ? new ExpiredError() : statuses.length ? new Error('所有线路都不可用') : new OfflineError()))
      }
    }
    function check() {
      let l = live()
      const t = now()
      if (!l.length) return
      // 同时开着的几条都没响应：等够了就停掉早的，好腾出位置换下一条
      if (l.length > 1) for (const a of l) if (!a.first && t - a.t0 > (job.race ? 2400 : 12000) && live().length > 1) drop(a, '一直没响应')
      l = live()
      const lead = l.reduce((a, b) => (b.pos > a.pos || (b.pos === a.pos && rate(b) > rate(a)) ? b : a))
      // 两条都在跑：落后又不比领先者快的，停掉
      if (l.length > 1) { for (const a of l) if (a !== lead && lead.first && t - lead.first > 300 && t - a.t0 > 1200 && rate(a) <= rate(lead)) drop(a, '跑不赢另一条线路') }
      if (live().length > 1 || t - lastSwitch < 500) return
      const buffer = job.ahead(), urgent = buffer < 4, idle = (t - (lead.first ? lead.last : lead.t0)) / 1000, el = (t - lead.t0) / 1000
      const left = total - lead.pos, v = rate(lead), eta = v ? left / v : Infinity
      let why = ''
      if (!lead.first && el > (job.race ? (urgent ? 1.2 : 3) : 8)) why = `${el.toFixed(1)} 秒没响应`
      else if (lead.first && idle > (job.race ? (urgent ? 1 : 2.5) : 8)) why = `停住 ${idle.toFixed(1)} 秒`
      else if (job.race && lead.first && el > 1 && eta > 1 && total > SMALL && eta > Math.max(urgent ? 1.5 : 4, buffer - 4)) why = `${(v / 1048576).toFixed(2)}MB/s，还要 ${eta.toFixed(0)} 秒，缓冲只剩 ${buffer.toFixed(0)} 秒`
      if (!why || !untried.length) return
      // 单纯嫌慢时，已知更慢的线路没有换的意义
      const next = board.score(hostOf(untried[0]))
      if (idle < 1 && lead.first && next !== null && next < v * 1.2) return
      const from = short(lead.host)
      if (launch()) job.log?.(`换线 ${from} → ${short(all[all.length - 1].host)}：${why}`)
    }
    const timer = setInterval(check, TICK)
    if (job.signal?.aborted) return onAbort()
    job.signal?.addEventListener('abort', onAbort)
    if (!launch()) return finish(() => reject(new Error('没有可用线路')))
    // 索引这类小请求直接多路齐发：几 KB 的代价换最低起播延迟，也顺便量出各线路的延迟
    if (job.race && total <= SMALL) { const known = untried.length && board.fresh(all[0].host); for (let i = known ? 1 : 3; i > 0; i--) launch() }
  })
}
/** 每个分片最多 16 条连接。不随缓冲增减：降了连接数，自动清晰度会误以为网变慢 */
const LIMIT = 24, WIDTH = 16, BLOCK = 256 * 1024
let active = 0, seq = 0, received = 0
const queue: { order: number; go(): void }[] = []
/** 全部分片共用 24 个名额，先来的分片（离播放点最近）优先 */
const acquire = (order: number) => new Promise<void>((go) => { if (active < LIMIT) { active++; go() } else { queue.push({ order, go }); queue.sort((a, b) => a.order - b.order) } })
const free = () => { const q = queue.shift(); if (q) q.go(); else active-- }

/** 多条连接同时取一个大分片；小分片，或关掉了加速，走 fetchRange */
export async function fetchParallel(job: Job): Promise<{ data: ArrayBuffer; host: string }> {
  const { board, start, end } = job, total = end - start + 1
  if (!job.race || total < BLOCK * 2) return fetchRange(job)
  const size = Math.min(1024 * 1024, Math.max(BLOCK, Math.ceil(total / 32))), blocks = Math.ceil(total / size), order = seq++
  const buf = new Uint8Array(total), ctl = new AbortController(), using = new Map<string, number>(), bytes = new Map<string, number>()
  const abort = () => ctl.abort()
  if (job.signal?.aborted) throw new DOMException('aborted', 'AbortError')
  job.signal?.addEventListener('abort', abort)
  const t0 = performance.now(), before = received
  let next = 0, done = 0, running = 0, got = 0, reported = 0, reportAt = performance.now()
  const report = (n: number, force = false) => { got += n; received += n; const t = performance.now(); if (got > reported && (force || t - reportAt > 100)) { job.onProgress?.(t - reportAt, got - reported, total - got); reported = got; reportAt = t } }
  /** 速度接近的线路分摊，明显慢的不用；没成绩时用接口给的头两条 */
  const pick = () => {
    const ranked = board.rank(job.urls), v = (u: string) => Math.max(0, board.score(hostOf(u)) ?? 0), top = v(ranked[0])
    const good = top ? ranked.filter((u) => v(u) >= top * 0.4) : ranked.slice(0, 2), load = (u: string) => ((using.get(u) ?? 0) + 1) / (v(u) || 1)
    return good.reduce((a, b) => (load(b) < load(a) ? b : a))
  }
  try {
    await new Promise<void>((resolve, reject) => {
      const block = async (i: number) => {
        await acquire(order)
        try {
          if (ctl.signal.aborted) throw new DOMException('aborted', 'AbortError')
          const from = i * size, to = Math.min(total, from + size) - 1, first = pick()
          using.set(first, (using.get(first) ?? 0) + 1)
          let seen = 0
          try {
            const r = await fetchRange({ ...job, start: start + from, end: start + to, first, signal: ctl.signal, onProgress: (_, b) => { seen += b; report(b) } })
            buf.set(new Uint8Array(r.data), from); report(to - from + 1 - seen); bytes.set(r.host, (bytes.get(r.host) ?? 0) + to - from + 1)
          } finally { using.set(first, using.get(first)! - 1) }
        } finally { free() }
      }
      const pump = () => {
        while (next < blocks && running < WIDTH) { running++; void block(next++).then(() => { running--; if (++done === blocks) resolve(); else pump() }, reject) }
      }
      ctl.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      pump()
    })
    report(0, true)
    // 同时在下的其他分片也算进来，才是真实的总速度
    board.recordTotal((received - before) / Math.max(0.05, (performance.now() - t0) / 1000))
    return { data: buf.buffer, host: [...bytes].sort((a, b) => b[1] - a[1])[0][0] }
  } finally { ctl.abort(); job.signal?.removeEventListener('abort', abort) }
}
export const short = (h: string) => h.replace(/^upos-[a-z]+-/, '').replace(/\.(bilivideo\.com|akamaized\.net)$/, '')

/** 并行探测：每条线路取一小段量速度，2.5 秒内没下完的按已下到的量计分 */
export async function probe(urls: string[], board: Scoreboard, o: { from?: number; bytes?: number; fetch?: typeof fetch; signal?: AbortSignal } = {}) {
  const from = o.from ?? 0, bytes = o.bytes ?? 256 * 1024
  await Promise.all(urls.map(async (u) => {
    const h = hostOf(u), t0 = performance.now(), ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 2500)
    o.signal?.addEventListener('abort', () => ctl.abort(), { once: true })
    let got = 0
    try {
      const r = await (o.fetch ?? fetch)(u, { headers: { Range: `bytes=${from}-${from + bytes - 1}` }, signal: ctl.signal, cache: 'no-store', credentials: 'omit' })
      if (r.status !== 206 || !r.body) { board.ban(h, 10 * 60e3); return }
      board.ttfb(h, performance.now() - t0)
      const rd = r.body.getReader()
      for (;;) { const { done, value } = await rd.read(); if (done) break; got += value.length }
      board.record(h, got, performance.now() - t0)
    } catch { if (o.signal?.aborted) return; if (got) board.punish(h, got / 2.5); else board.ban(h, 3 * 60e3) }
    finally { clearTimeout(t) }
  }))
}
