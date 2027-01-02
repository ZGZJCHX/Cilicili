/** 屏蔽标签、标题词和 UP 跟着账号走。B 站没有这样的列表，所以打包存进账号的弹幕屏蔽词（正则类，每条最多 200 字节，汉字算 3 个；B 站的提示写的是“200字”，2027-01-02 实测 123 字节能存、327 字节被拒）。
 *  这里只有纯函数，界面也引用它来藏起这些记录；读写接口在 feed.ts。 */
import type { FeedFilter } from './_feed-core'

export interface SyncRule { id: number | string; type: number; filter: string }
export interface SyncState { state: 'off' | 'busy' | 'ok' | 'error'; at?: number; message?: string }

const HEAD = 'Cilicili屏蔽', LIMIT = 195, utf8 = new TextEncoder(), size = (s: string) => utf8.encode(s).length
/** 全部取消屏蔽后留下的记号：有它说明是用户清空的，没有它说明记录被弄丢了 */
const EMPTY = HEAD + '空:'
export const isSyncRule = (r: { filter: string }) => !!r.filter?.startsWith(HEAD)

/** 一项屏蔽：T 匹配标签，I 匹配标题里的标签，W 标题词，U UP 主。键是“类别:内容”，值是 UP 的名字 */
export type Items = Map<string, string>
export function itemsOf(f: FeedFilter): Items {
  const m: Items = new Map()
  for (const x of f.blockTags) m.set('T:' + x, '')
  for (const x of f.blockTagsInTitle) m.set('I:' + x, '')
  for (const x of f.blockTitleWords) m.set('W:' + x, '')
  for (const u of f.blockUps) m.set('U:' + u.mid, u.name)
  return m
}
/** 只增减变化的部分，原来的顺序不动 */
export function patchItems(f: FeedFilter, add: Items, del: Iterable<string>): FeedFilter {
  const gone = new Set(del), have = itemsOf(f), fresh = [...add].filter(([k]) => !have.has(k))
  const list = (kind: string, old: string[]) => [...old.filter((x) => !gone.has(kind + ':' + x)), ...fresh.filter(([k]) => k.startsWith(kind + ':')).map(([k]) => k.slice(2))]
  return { ...f, blockTags: list('T', f.blockTags), blockTagsInTitle: list('I', f.blockTagsInTitle), blockTitleWords: list('W', f.blockTitleWords),
    blockUps: [...f.blockUps.filter((u) => !gone.has('U:' + u.mid)), ...fresh.filter(([k]) => k.startsWith('U:')).map(([k, name]) => ({ mid: Number(k.slice(2)), name }))] }
}

// ---------- 和屏蔽词互转 ----------
// 存的内容要是合法的正则，也不能被转义或截断，所以英文标点和空格一律写成 %XX
const enc = (s: string) => s.replace(/[^\w\-\u0080-\uffff]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))
const dec = (s: string) => s.replace(/%([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
const KINDS: Record<string, string> = { 标签: 'TI', 仅标签: 'T', 仅标题: 'I', 标题词: 'W', UP: 'U' }
interface Token { kind: string; text: string }
const key = (t: Token) => t.kind + ':' + (t.kind === 'UP' ? t.text.split('=')[0] : t.text)

function tokensOf(items: Items): Token[] {
  const out: Token[] = []
  for (const [k, name] of items) {
    const v = k.slice(2), text = enc(v)
    if (k[0] === 'T') out.push({ kind: items.has('I:' + v) ? '标签' : '仅标签', text })
    else if (k[0] === 'I') { if (!items.has('T:' + v)) out.push({ kind: '仅标题', text }) }
    else if (k[0] === 'W') out.push({ kind: '标题词', text })
    else out.push({ kind: 'UP', text: text + '=' + enc(name.slice(0, 20)) })
  }
  return out.filter((t) => t.text && size(HEAD + t.kind + ':' + t.text) <= LIMIT)
}
function read(r: SyncRule): Token[] {
  const m = /^(标签|仅标签|仅标题|标题词|UP):(.*)$/s.exec(r.filter.slice(HEAD.length))
  return m ? m[2].split(',').filter(Boolean).map((text) => ({ kind: m[1], text })) : []
}
export function decode(rules: SyncRule[]): Items {
  const m: Items = new Map()
  for (const r of rules) if (isSyncRule(r)) for (const t of read(r)) {
    if (t.kind === 'UP') { const [mid, name = ''] = t.text.split('='); if (Number(mid) > 0) m.set('U:' + Number(mid), dec(name)) }
    else for (const k of KINDS[t.kind]) m.set(k + ':' + dec(t.text), '')
  }
  return m
}
function pack(tokens: Token[]): string[] {
  const out: string[] = []
  for (const kind of Object.keys(KINDS)) {
    let cur = ''
    for (const t of tokens) if (t.kind === kind) {
      if (cur && size(cur + ',' + t.text) > LIMIT) { out.push(cur); cur = '' }
      cur += cur ? ',' + t.text : `${HEAD}${kind}:${t.text}`
    }
    if (cur) out.push(cur)
  }
  return out
}

/** 三方合并：base 是上次同步完账号里有的。本机比 base 多的是新加的，少的是取消的；其余以账号为准 */
export function merge(local: Items, rules: SyncRule[], base: Set<string>): { want: Items; add: Items; del: string[] } {
  const cloud = decode(rules)
  // 一条记录都不剩，是在别处被清掉或接口出错，不跟着删，重新传上去
  if (!rules.length) base = new Set()
  const want: Items = new Map()
  for (const [k, v] of cloud) if (local.has(k) || !base.has(k)) want.set(k, v)
  for (const [k, v] of local) if (cloud.has(k) || !base.has(k)) want.set(k, want.get(k) || v)
  return { want, add: new Map([...want].filter(([k]) => !local.has(k))), del: [...local.keys()].filter((k) => !want.has(k)) }
}

/** 账号里的记录要怎么改才等于 want。已经对的不动；先加后删，中途断了也不会丢 */
export function plan(want: Items, rules: SyncRule[]): { add: string[]; del: SyncRule[] } {
  const need = new Map(tokensOf(want).map((t) => [key(t), t])), covered = new Set<string>(), keep: SyncRule[] = [], del: SyncRule[] = []
  for (const r of rules) {
    if (!isSyncRule(r)) continue
    const ts = read(r)
    if (!ts.length) continue // 更新的版本写的，不认识就别碰
    if (ts.every((t) => need.has(key(t))) && ts.some((t) => !covered.has(key(t)))) { keep.push(r); ts.forEach((t) => covered.add(key(t))) } else del.push(r)
  }
  // 新加的并进同类里最空的那条，免得加一个标签就多一条记录
  for (const kind of Object.keys(KINDS)) {
    if (![...need].some(([k, t]) => t.kind === kind && !covered.has(k))) continue
    const r = keep.filter((x) => read(x)[0].kind === kind).sort((a, b) => size(a.filter) - size(b.filter))[0]
    if (!r || size(r.filter) > LIMIT * .8) continue
    keep.splice(keep.indexOf(r), 1); del.push(r)
    for (const t of read(r)) if (!keep.some((x) => read(x).some((y) => key(y) === key(t)))) covered.delete(key(t))
  }
  if (!need.size) return { add: del.length && !rules.some((r) => r.filter === EMPTY) ? [EMPTY] : [], del }
  return { add: pack([...need].filter(([k]) => !covered.has(k)).map(([, t]) => t)), del }
}

export interface SyncIo { list(): Promise<SyncRule[]>; add(filter: string): Promise<number | string | undefined>; del(r: SyncRule): Promise<void> }
/** 照 plan 改账号，返回新的 base。写不进去的留给下次；retry = 被另一台电脑同时改乱了，该马上再来一次 */
export async function push(want: Items, rules: SyncRule[], io: SyncIo): Promise<{ base: string[]; error?: any; retry: boolean; wrote: number; removed: number }> {
  const p = plan(want, rules), known = new Set([...want.keys(), ...decode(rules).keys()]), mine = new Map<string, string>()
  let left = rules, error: any, wrote = 0, removed = 0
  const stop = (e: any) => e?.code === undefined || [-101, -111, -352, -403, -412, -509, -799].includes(Number(e.code)) // 断网、没登录、被限流：别再试
  for (const filter of p.add) {
    try { const id = await io.add(filter); wrote++; if (id) mine.set(String(id), filter); left = [...left, { id: id ?? 0, type: 1, filter }] } catch (e) { error = e; if (stop(e)) break }
  }
  if (!error || !stop(error)) for (const r of p.del) {
    // 这条里还要的都在别处有了才删；只有一部分没写进去时，其余照删，也好腾出位置
    const rest = left.filter((x) => x !== r), safe = decode(rest)
    if ([...decode([r]).keys()].some((k) => want.has(k) && !safe.has(k))) continue
    try { await io.del(r); removed++; left = rest } catch (e) { error ??= e; if (stop(e)) break }
  }
  // 以账号里真实的结果为准：另一台电脑可能同时在改。自己写的按写入时的原文算，免得 B 站改了大小写后来回重写
  if (wrote || removed) try { left = (await io.list()).map((r) => ({ ...r, filter: mine.get(String(r.id)) ?? r.filter })) } catch (e) { error ??= e }
  const now = decode(left)
  // 别的电脑刚加的不算进 base，否则下次会被当成本机取消的
  return { base: [...now.keys()].filter((k) => known.has(k)), error, retry: !error && tokensOf(want).some((t) => ![...KINDS[t.kind] ?? 'U'].every((k) => now.has(k + ':' + dec(t.text.split('=')[0])))), wrote, removed }
}
