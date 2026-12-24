import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ExternalLink, RotateCw, X } from 'lucide-react'
import { resolveLink } from '@/lib/link'
import { nav } from '@/lib/nav'
import { Button, Empty, ErrorState, IconButton, Spinner } from '@/ui'
import { HIDE_CSS } from './css'
import s from './web.module.css'

/** <webview> 上用到的方法；页面 dom-ready 之前调用会抛错 */
type View = HTMLElement & { src: string; reload(): void; stop(): void; goBack(): void; canGoBack(): boolean; insertCSS(css: string): Promise<string>; getURL(): string }
const ALLOWED = /^https:\/\/([\w-]+\.)*bilibili\.com\//
/** 这些页面应用里有原生版本，点到就切过去 */
const NATIVE = new Set(['video', 'season', 'room', 'space'])

export default function WebPage({ url, title }: { url: string; title?: string }) {
  const src = url?.replace(/^(http:)?\/\//, 'https://') ?? ''
  if (!ALLOWED.test(src)) return <Empty title="这个网页不能在应用里打开"><p>只支持 B 站的页面。</p>{/^https?:\/\//.test(src) && <Button onClick={() => window.bili.openExternal(src)}>在浏览器打开</Button>}</Empty>
  return <Frame key={src} src={src} title={title} />
}

function Frame({ src, title }: { src: string; title?: string }) {
  const ref = useRef<HTMLElement>(null)
  const [loading, setLoading] = useState(true), [ready, setReady] = useState(false), [error, setError] = useState(''), [page, setPage] = useState('')
  // 官方登录页带密码登录，换成应用自己的扫码弹窗
  const [canBack, setCanBack] = useState(false)
  const [needLogin, setNeedLogin] = useState(false), [round, setRound] = useState(0)
  useEffect(() => window.bili.on('auth:changed', () => { setNeedLogin(false); setReady(false); setRound((n) => n + 1) }), [])
  useEffect(() => {
    const v = ref.current as View
    const on: Record<string, (e: any) => void> = {
      'did-start-loading': () => setLoading(true),
      'did-stop-loading': () => { setLoading(false); setReady(true); try { setCanBack((v as View).canGoBack()) } catch {} },
      'did-navigate-in-page': () => { try { setCanBack((v as View).canGoBack()) } catch {} },
      'did-start-navigation': (e) => {
        if (!e.isMainFrame || e.isInPlace) return
        setError('')
        if (/^https:\/\/passport\.bilibili\.com\/(login|pc\/passport\/login)/.test(e.url)) { setNeedLogin(true); try { v.stop() } catch {} }
      },
      // 样式在显示前注入，避免官方顶栏闪一下
      'load-commit': (e) => { if (e.isMainFrame) void v.insertCSS(HIDE_CSS).catch(() => {}) },
      'dom-ready': () => { void v.insertCSS(HIDE_CSS).then(() => setReady(true), () => setReady(true)) },
      'page-title-updated': (e) => setPage(String(e.title).replace(/[-_ ]*(哔哩哔哩|bilibili).*$/i, '')),
      'did-fail-load': (e) => { if (e.isMainFrame && e.errorCode !== -3) setError(e.errorDescription || '网页打不开') },
      // 本来就是来看某个视频的网页版时不拦，页面自己改地址会被误认成跳走
      'will-navigate': (e) => { const r = resolveLink(e.url); if (r && NATIVE.has(r.name) && !NATIVE.has(resolveLink(src)?.name ?? '')) { v.stop(); nav.to(r) } },
    }
    for (const [k, f] of Object.entries(on)) v.addEventListener(k, f)
    return () => { for (const [k, f] of Object.entries(on)) v.removeEventListener(k, f) }
  }, [round])
  const view = () => ref.current as View
  const current = () => { try { return view().getURL() || src } catch { return src } }
  return <div className={s.web}>
    <div className={s.bar}>
      {/* 离开本页用顶栏的返回；这里只在网页内部跳过页之后出现 */}
      {canBack && <IconButton label="网页后退" onClick={() => { try { view().goBack() } catch {} }}><ArrowLeft size={18} /></IconButton>}
      <IconButton label={loading ? '停止加载' : '刷新'} onClick={() => { try { loading ? view().stop() : view().reload() } catch {} }}>{loading ? <X size={18} /> : <RotateCw size={17} />}</IconButton>
      <strong className="clamp1">{title || page}</strong>
      {loading && ready && <Spinner size={15} />}
      <Button small kind="ghost" icon={<ExternalLink size={15} />} onClick={() => window.bili.openExternal(current())}>在浏览器打开</Button>
    </div>
    <div className={s.body}>
      <webview key={round} ref={ref as any} className={s.view} data-ready={ready || undefined} src={src} allowpopups={'true' as any} />
      {!ready && !error && !needLogin && <div className={s.wait}><Spinner size={28} /></div>}
      {needLogin && <div className={s.fail}><Empty title="登录后才能看"><p>扫码登录后这个页面会自动重新打开。</p><Button kind="primary" onClick={() => window.dispatchEvent(new Event('app:login'))}>扫码登录</Button></Empty></div>}
      {error && !needLogin && <div className={s.fail}><ErrorState error={error} onRetry={() => { setError(''); try { view().reload() } catch {} }} /></div>}
    </div>
  </div>
}
