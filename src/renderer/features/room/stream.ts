/** 取流与播放：选线路、追最新画面、卡住或出错时换线重连 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import Hls from 'hls.js'
import { lget } from './data'
import { every } from '@/lib/idle'

export interface Quality { qn: number; name: string }
export type StreamStatus = 'loading' | 'playing' | 'offline' | 'blocked' | 'error'
interface Line { url: string; codec: string; format: string; qn: number }

const MIME: Record<string, string> = { avc: 'avc1.640028', hevc: 'hvc1.1.6.L120.90', av1: 'av01.0.08M.08' }
const canPlay = (c: string) => typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(`video/mp4; codecs="${MIME[c]}"`)

/** 从接口返回里排出可用线路：fmp4 优先于 ts；编码按设置，自动时能放 HEVC 就用 HEVC */
export function pickLines(playurl: any, pref: string): { lines: Line[]; qualities: Quality[]; current: number } {
  const order = [...new Set([pref === 'auto' ? 'hevc' : pref, 'avc', 'hevc'])].filter(canPlay)
  const lines: Line[] = []
  let accept: number[] = []
  for (const format of ['fmp4', 'ts']) {
    const codecs = playurl.stream.filter((s: any) => s.protocol_name === 'http_hls').flatMap((s: any) => s.format).filter((f: any) => f.format_name === format).flatMap((f: any) => f.codec)
    for (const name of order) for (const c of codecs.filter((x: any) => x.codec_name === name)) {
      if (!accept.length) accept = c.accept_qn
      for (const u of c.url_info) lines.push({ url: u.host + c.base_url + u.extra, codec: name, format, qn: c.current_qn })
    }
  }
  const qualities = [...accept].sort((a, b) => b - a).map((qn) => ({ qn, name: playurl.g_qn_desc.find((x: any) => x.qn === qn)?.desc ?? String(qn) }))
  return { lines, qualities, current: lines[0]?.qn ?? 0 }
}

/** 跳到最新画面 */
export function toLive(v: HTMLVideoElement | null) {
  if (!v?.buffered.length) return
  const end = v.buffered.end(v.buffered.length - 1)
  if (end - v.currentTime > 2.5) v.currentTime = end - 1.5
}

export function useStream(video: RefObject<HTMLVideoElement | null>, roomId: number, qn: number, codec: string) {
  const [status, setStatus] = useState<StreamStatus>('loading')
  const [message, setMessage] = useState('')
  const [info, setInfo] = useState<{ qualities: Quality[]; current: number; codec: string; line: number; lines: number }>({ qualities: [], current: 0, codec: '', line: 0, lines: 0 })
  const [nonce, setNonce] = useState(0)
  const skip = useRef<() => void>(() => {})

  useEffect(() => {
    const v = video.current!
    let dead = false, hls: Hls | null = null, lines: Line[] = [], at = 0, attempt = 0, timer = 0, stuck = 0, last = -1, recovered = false
    const stop = () => { hls?.destroy(); hls = null }
    const fail = (text: string) => { stop(); setStatus('error'); setMessage(text) }
    const reload = () => {
      stop(); clearTimeout(timer)
      if (++attempt > 6) return fail('连不上这个直播间的视频流')
      setStatus('loading')
      timer = window.setTimeout(load, Math.min(8000, 500 * 2 ** (attempt - 1)))
    }
    const next = () => { if (dead) return; if (++at < lines.length) start(); else reload() }
    function start() {
      stop(); stuck = 0; last = -1; recovered = false; halted = false
      const line = lines[at]
      setInfo((i) => ({ ...i, codec: line.codec, current: line.qn, line: at + 1, lines: lines.length }))
      if (!Hls.isSupported()) return fail('当前环境放不了直播')
      const h = (hls = new Hls({ liveSyncDuration: 3, liveMaxLatencyDuration: 12, maxLiveSyncPlaybackRate: 1.2, backBufferLength: 30, maxBufferLength: 20, manifestLoadingMaxRetry: 1, levelLoadingMaxRetry: 2 }))
      h.on(Hls.Events.ERROR, (_e, d) => {
        if (!d.fatal || h !== hls) return
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) { recovered = true; h.recoverMediaError() } else next()
      })
      h.loadSource(line.url)
      h.attachMedia(v)
      h.on(Hls.Events.MANIFEST_PARSED, () => void v.play().catch(() => {}))
    }
    async function load() {
      try {
        const d = await lget('/xlive/web-room/v2/index/getRoomPlayInfo', { room_id: roomId, protocol: '0,1', format: '0,1,2', codec: '0,1,2', qn, platform: 'web', ptype: 8 }, true)
        if (dead) return
        if (d.live_status !== 1) { stop(); return setStatus('offline') }
        if (d.encrypted && !d.pwd_verified) { setStatus('blocked'); return setMessage('这是加密直播间，需要密码') }
        if (d.is_locked || d.is_hidden) { setStatus('blocked'); return setMessage('这个直播间暂时不能观看') }
        if (!d.playurl_info) { setStatus('blocked'); return setMessage('没有拿到播放地址') }
        const p = pickLines(d.playurl_info.playurl, codec)
        setInfo((i) => ({ ...i, qualities: p.qualities }))
        if (!p.lines.length) return fail('这个直播间只提供 FLV 流，暂时放不了')
        lines = p.lines; at = 0; start()
      } catch (e) { if (!dead) { setMessage(e instanceof Error ? e.message : String(e)); reload() } }
    }
    const playing = () => { attempt = 0; setStatus('playing') }
    v.addEventListener('playing', playing)
    // 暂停就停掉分片下载，继续播放时接上并跳到最新
    let halted = false
    const halt = () => { if (hls && v.readyState > 0) { hls.stopLoad(); halted = true } }
    const resume = () => {
      if (!halted || !hls) return
      halted = false
      hls.once(Hls.Events.FRAG_BUFFERED, () => toLive(v))
      hls.startLoad(-1)
    }
    v.addEventListener('pause', halt); v.addEventListener('play', resume)
    const unwatch = every(2000, () => {
      if (!hls || v.paused) { stuck = 0; return }
      if (v.currentTime !== last) { last = v.currentTime; stuck = 0 }
      else if (++stuck >= 5) { stuck = 0; next() }
      // 落后太多（比如窗口睡过一阵）直接跳到最新
      if (v.buffered.length && v.buffered.end(v.buffered.length - 1) - v.currentTime > 10) toLive(v)
    })
    skip.current = next
    setStatus('loading'); setMessage('')
    void load()
    return () => {
      dead = true; clearTimeout(timer); unwatch(); v.removeEventListener('playing', playing); v.removeEventListener('pause', halt); v.removeEventListener('play', resume)
      stop(); v.removeAttribute('src'); v.load()
    }
  }, [roomId, qn, codec, nonce])

  return { status, message, info, reload: useCallback(() => setNonce((n) => n + 1), []), nextLine: useCallback(() => skip.current(), []), setOffline: useCallback(() => setStatus('offline'), []) }
}
