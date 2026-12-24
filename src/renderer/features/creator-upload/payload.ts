/** 投稿表单的数据结构、校验和提交 JSON。纯函数，单测直接跑。字段依据 docs/api/creator-upload.md §5、§6 */
export interface Part {
  key: string; title: string
  /** 主进程里的上传任务 */
  taskId?: string
  /** 已投稿件里原有的分P */
  origin?: { cid: number; filename: string; duration: number; reject?: string }
}
export interface Cover { /** data URL 或已在 B 站的地址 */ wide: string; tall: string }
/** 编辑稿件时弹幕和评论的原状态接口给不全，keep = 不改动 */
export type Tri = 'keep' | 'on' | 'off'
export interface Form {
  parts: Part[]
  title: string; cover: Cover | null
  copyright: 1 | 2; source: string
  type: number; tags: string[]; desc: string; dynamic: string
  statement: number | null
  /** 秒；0 = 立即发布 */
  dtime: number
  season: { id: number; section: number; title: string } | null
  danmaku: Tri; reply: Tri; selection: boolean
  onlySelf: boolean; recreate: boolean; noReprint: boolean; quiet: boolean; watermark: boolean
  dolby: boolean; lossless: boolean
}
export const TITLE_MAX = 80, DESC_MAX = 2000, DYNAMIC_MAX = 233, TAG_MAX = 10, TAG_LEN = 20
export const blank = (): Form => ({
  parts: [], title: '', cover: null, copyright: 1, source: '', type: 0, tags: [], desc: '', dynamic: '', statement: null, dtime: 0, season: null,
  danmaku: 'on', reply: 'on', selection: false, onlySelf: false, recreate: false, noReprint: true, quiet: false, watermark: false, dolby: false, lossless: false,
})
/** 按码点计数，表情算一个 */
export const len = (t: string) => [...t].length
export const https = (u: string) => (u ? u.replace(/^(http:)?\/\//, 'https://') : '')

export interface TaskLite { id: string; state: string; error?: string; filename?: string; cid?: number }
export type Field = 'parts' | 'title' | 'cover' | 'source' | 'type' | 'tags' | 'desc' | 'dynamic' | 'statement' | 'dtime' | 'season'
export type Errors = Partial<Record<Field, string>>
/** 顺序就是页面从上到下的顺序，提交时跳到第一个 */
export const FIELDS: Field[] = ['parts', 'title', 'source', 'type', 'tags', 'desc', 'dynamic', 'cover', 'statement', 'dtime', 'season']

export function validate(f: Form, tasks: TaskLite[], now = Date.now() / 1000, opt: { seasonMulti?: boolean; lockTime?: boolean } = {}): Errors {
  const e: Errors = {}
  const byId = new Map(tasks.map((t) => [t.id, t]))
  if (!f.parts.length) e.parts = '先选一个视频'
  else for (const [i, p] of f.parts.entries()) {
    const who = f.parts.length > 1 ? `第 ${i + 1} P ` : '视频'
    const t = p.taskId ? byId.get(p.taskId) : undefined
    if (p.taskId ? !t : !p.origin) { e.parts = who + '的上传记录不在了，请移除后重新选择'; break }
    if (t && t.state !== 'done') { e.parts = t.state === 'error' ? who + '上传失败，请重试或移除' : t.state === 'paused' ? who + '暂停了，继续上传后才能提交' : who + '还没传完'; break }
    if (f.parts.length > 1 && !p.title.trim()) { e.parts = who + '还没有标题'; break }
    if (len(p.title) > TITLE_MAX && f.parts.length > 1) { e.parts = who + `标题超过 ${TITLE_MAX} 字`; break }
  }
  if (!f.title.trim()) e.title = '写个标题'
  else if (len(f.title.trim()) > TITLE_MAX) e.title = `标题最多 ${TITLE_MAX} 字`
  if (!f.cover?.wide) e.cover = '选一张封面'
  if (f.copyright === 2 && !f.source.trim()) e.source = '转载要写明原视频链接或出处'
  if (!f.type) e.type = '选一个分区'
  if (!f.tags.length) e.tags = '至少加一个标签'
  else if (f.tags.length > TAG_MAX) e.tags = `最多 ${TAG_MAX} 个标签`
  else if (f.tags.some((t) => len(t) > TAG_LEN)) e.tags = `单个标签最多 ${TAG_LEN} 字`
  if (f.statement === null) e.statement = '选一项创作声明'
  if (len(f.desc) > DESC_MAX) e.desc = `简介最多 ${DESC_MAX} 字`
  if (len(f.dynamic) > DYNAMIC_MAX) e.dynamic = `动态最多 ${DYNAMIC_MAX} 字`
  if (f.dtime && !opt.lockTime && (f.dtime < now + 300 || f.dtime > now + 15 * 86400)) e.dtime = '发布时间要在 5 分钟之后、15 天以内'
  if (f.season && f.parts.length > 1 && opt.seasonMulti === false) e.season = '多P视频不能加入合集'
  return e
}

function videos(f: Form, tasks: TaskLite[]) {
  const byId = new Map(tasks.map((t) => [t.id, t])), one = f.parts.length === 1
  return f.parts.map((p) => {
    const t = p.taskId ? byId.get(p.taskId) : undefined, src = t ? { filename: t.filename!, cid: t.cid! } : { filename: p.origin!.filename, cid: p.origin!.cid }
    return { filename: src.filename, title: (one ? f.title : p.title).trim(), desc: '', cid: src.cid }
  })
}
const base = (f: Form, tasks: TaskLite[]) => ({
  videos: videos(f, tasks), cover: f.cover!.wide, cover43: f.cover!.tall, ai_cover: false as unknown, is_ab_cover: 0, ab_cover_info: null,
  title: f.title.trim(), ...(f.copyright === 2 ? { source: f.source.trim() } : {}),
  creation_statement: { id: f.statement! }, tag: f.tags.join(','), desc: f.desc, dynamic: f.dynamic,
  is_only_self: f.onlySelf ? 1 : 0, watermark: { state: f.watermark ? 1 : 0 },
  dolby: f.dolby ? 1 : 0, lossless_music: f.lossless ? 1 : 0, interactive: 0, web_os: 1,
})
export function buildAdd(f: Form, tasks: TaskLite[]) {
  return {
    ...base(f, tasks), copyright: f.copyright as number, human_type2: f.type, tid: 21,
    ...(f.dtime ? { dtime: f.dtime } : {}),
    recreate: f.recreate ? 1 : -1, space_hidden: 2, subtitle: { open: 0, lan: '' }, no_reprint: f.copyright === 1 && f.noReprint ? 1 : 0,
    up_selection_reply: f.selection && f.reply !== 'off', up_close_reply: f.reply === 'off', up_close_danmu: f.danmaku === 'off',
    no_disturbance: f.season && f.quiet ? 1 : 0, act_reserve_create: 0,
  }
}

/** archive/view 返回里用到的部分 */
export interface View {
  archive: {
    aid: number; bvid: string; tid: number; title: string; cover: string; cover43: string; tag: string; desc: string; desc_v2: unknown; desc_format_id: number; dynamic: string; dynamic_v2: unknown
    copyright: number; source: string; no_reprint: number; dtime: number; state: number; state_desc: string; reject_reason: string; mission_id: number; topic_id: number; is_only_self: number
    creation_statement?: { id: number }; human_type2?: { id: number; name: string }; can_edit_human_type2?: boolean
    recreate?: { auth: number; editable: number; switch: number }; attrs?: { is_dolby?: number; lossless_music?: number; is_owner?: number }
    charging_pay?: number; ugcpay?: number; interactive?: number; premiere?: number; is_playlet?: number; is_ab_cover?: number; ai_cover?: number; porder?: unknown; vote?: unknown
  }
  videos: { cid: number; filename: string; title: string; duration: number; reject_reason: string; fail_desc?: string }[] | null
  replace_check?: { can_replace: boolean; message: string; can_add_video: boolean; add_video_message: string; can_del_video: boolean; del_video_message: string }
  reply?: { state: number; up_selection: boolean }; subtitle?: { allow: boolean; lan: string }; watermark?: { state: number }
  space_hidden?: number; no_disturbance?: number; in_season?: boolean; can_edit_delay?: boolean; staffs?: { title: string; mid: number }[] | null
}
export function fromView(v: View): Form {
  const a = v.archive
  return {
    ...blank(), parts: (v.videos ?? []).map((x) => ({ key: 'o' + x.cid, title: x.title, origin: { cid: x.cid, filename: x.filename, duration: x.duration, reject: x.reject_reason || x.fail_desc || undefined } })),
    title: a.title, cover: a.cover ? { wide: https(a.cover), tall: https(a.cover43) } : null, copyright: a.copyright === 2 ? 2 : 1, source: a.source ?? '',
    type: a.human_type2?.id ?? 0, tags: a.tag ? a.tag.split(',').filter(Boolean) : [], desc: a.desc ?? '', dynamic: a.dynamic ?? '', statement: a.creation_statement?.id ?? -1,
    dtime: a.dtime > Date.now() / 1000 ? a.dtime : 0, danmaku: 'keep', reply: 'keep', selection: !!v.reply?.up_selection,
    onlySelf: !!a.is_only_self, recreate: a.recreate?.switch === 1, noReprint: !!a.no_reprint, quiet: !!v.no_disturbance, watermark: !!v.watermark?.state,
    dolby: !!a.attrs?.is_dolby, lossless: !!a.attrs?.lossless_music,
  }
}
/** 带有这些设置的稿件，客户端表单覆盖不到，提交可能把它们清掉 */
export function unsupported(v: View): string | null {
  const a = v.archive
  if (a.charging_pay || a.ugcpay) return '付费或充电专属'
  if (a.interactive) return '互动视频'
  if (a.premiere) return '首映'
  if (a.is_playlet) return '短剧'
  if (a.is_ab_cover) return '多封面测试'
  if (a.porder) return '商业推广'
  if (v.staffs?.length) return '联合投稿'
  if (!a.human_type2?.id) return '旧分区'
  return null
}
export function buildEdit(f: Form, tasks: TaskLite[], v: View) {
  const a = v.archive, untouched = fromView(v)
  const replyClosed = f.reply === 'keep' ? (v.reply ? v.reply.state !== 0 : undefined) : f.reply === 'off'
  return {
    ...base(f, tasks), aid: a.aid, new_web_edit: 1, handle_staff: false, topic_grey: 1,
    ai_cover: !!a.ai_cover,
    // 新版投稿会存成 3，用户没改类型就原样带回
    copyright: f.copyright === untouched.copyright ? a.copyright : f.copyright, source: f.copyright === 2 ? f.source.trim() : a.source ?? '',
    human_type2: f.type, tid: a.tid, desc_format_id: a.desc_format_id,
    ...(a.desc_v2 && f.desc === a.desc ? { desc_v2: a.desc_v2 } : {}), ...(a.dynamic_v2 && f.dynamic === a.dynamic ? { dynamic_v2: a.dynamic_v2 } : {}),
    ...(f.dtime ? { dtime: f.dtime } : {}),
    recreate: a.recreate?.auth ? (f.recreate ? 1 : -1) : 0, space_hidden: v.space_hidden ?? 2, subtitle: { open: v.subtitle?.allow ? 1 : 0, lan: v.subtitle?.lan ?? '' },
    no_reprint: a.no_reprint, no_disturbance: v.no_disturbance ?? 0, mission_id: a.mission_id, topic_id: a.topic_id,
    ...(replyClosed === undefined ? {} : { up_close_reply: replyClosed }), ...(f.danmaku === 'keep' ? {} : { up_close_danmu: f.danmaku === 'off' }),
    up_selection_reply: f.selection && !replyClosed,
  }
}

/** 提交失败的说明。captcha = 只能去官方页 */
export function explain(status: number, body: any, error?: string): { text: string; code?: number } {
  if (error) return { text: error === '请求超时' ? '没有等到结果。稿件可能已经投出，先去稿件列表确认，别急着再点一次。' : '网络没有连上：' + error }
  const code: number = body?.code ?? status, msg: string = body?.message && body.message !== '0' ? body.message : ''
  if (code === 601) return { code, text: 'B 站要求先完成验证码，客户端里不能代替你验证。' }
  if (code === 602 || code === 21515) return { code, text: 'B 站的风控拦下了这次投稿，请到官方页提交。' }
  if (status === 412 || code === 412 || code === -412) return { code, text: 'B 站认为内容或请求存在风险，拦下了这次提交。' }
  if (code === 21173) return { code, text: msg || '定时发布的时间不符合要求。' }
  if (code === 21588) return { code, text: ['视频检测没有通过。', ...Object.values(body?.data?.bvc_check ?? {})].join(' ') }
  if (code === -9999) return { code, text: '测试模式：没有真的提交。' }
  if (code === -101) return { code, text: '登录已失效，请重新登录后再提交。' }
  return { code, text: msg || `B 站没有接受这次提交（${code}）。` }
}
export function asText(f: Form, typeName: string, statement: string, when: string): string {
  return [`标题：${f.title}`, `类型：${f.copyright === 2 ? '转载，出处 ' + f.source : '自制'}`, `分区：${typeName}`, `标签：${f.tags.join(',')}`, `创作声明：${statement}`, when && `定时发布：${when}`, f.parts.length > 1 && '分P：\n' + f.parts.map((p, i) => `P${i + 1} ${p.title}`).join('\n'), f.dynamic && `动态：${f.dynamic}`, `简介：\n${f.desc}`].filter(Boolean).join('\n')
}

/** 封面取景：zoom 1 = 刚好铺满，cx/cy 是取景中心在原图里的比例 */
export interface Crop { zoom: number; cx: number; cy: number }
export function cropRect(w: number, h: number, ratio: number, c: Crop) {
  const fw = Math.min(w, h * ratio) / c.zoom, fh = fw / ratio
  const clamp = (v: number, max: number) => Math.min(Math.max(0, v), Math.max(0, max))
  return { x: clamp(c.cx * w - fw / 2, w - fw), y: clamp(c.cy * h - fh / 2, h - fh), w: fw, h: fh }
}
