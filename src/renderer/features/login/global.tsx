import { IS_PLAYER } from '@/lib/nav'
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Check, RotateCw } from 'lucide-react'
import { getMe } from '@/lib/me'
import { Button, Dialog, Spinner, toast } from '@/ui'
import s from './login.module.css'

type State = 'loading' | 'waiting' | 'scanned' | 'error'

/** 二维码登录：2 秒问一次状态，过期自动换新码 */
function Qr({ onDone }: { onDone(): void }) {
  const [src, setSrc] = useState(''), [state, setState] = useState<State>('loading'), [message, setMessage] = useState(''), [round, setRound] = useState(0)
  useEffect(() => {
    let stop = false, timer = 0, fails = 0
    const fail = (e: unknown) => { if (stop) return; setMessage(e instanceof Error ? e.message : String(e)); setState('error') }
    const start = async () => {
      try {
        const { url, key } = await window.bili.auth.qrStart()
        const png = await QRCode.toDataURL(url, { width: 520, margin: 0, errorCorrectionLevel: 'M', color: { dark: '#151214', light: '#ffffff' } })
        if (stop) return
        setSrc(png); setState('waiting')
        timer = window.setTimeout(() => poll(key), 2000)
      } catch (e) { fail(e) }
    }
    const poll = async (key: string) => {
      try {
        const r = await window.bili.auth.qrPoll(key)
        if (stop) return
        if (r.state === 'done') return onDone()
        if (r.state === 'expired') { setState('loading'); return void start() }
        if (r.state === 'error') { if (++fails >= 3) return fail(r.message || '登录状态查询失败') }
        else { fails = 0; setState(r.state) }
        timer = window.setTimeout(() => poll(key), 2000)
      } catch (e) { fail(e) }
    }
    setState('loading')
    void start()
    return () => { stop = true; clearTimeout(timer) }
  }, [round])
  const hint = state === 'loading' ? '正在生成二维码' : state === 'waiting' ? '用哔哩哔哩手机客户端扫码' : state === 'scanned' ? '已扫码，请在手机上确认' : message
  return <div className={s.box}>
    <div className={s.qr} data-state={state}>
      {src && <img src={src} alt="登录二维码" />}
      {state !== 'waiting' && <div className={s.cover}>
        {state === 'loading' && <Spinner size={32} />}
        {state === 'scanned' && <span className={s.ok}><Check size={36} strokeWidth={3} /></span>}
        {state === 'error' && <Button kind="primary" icon={<RotateCw size={15} />} onClick={() => setRound((n) => n + 1)}>重新获取</Button>}
      </div>}
    </div>
    <p className={s.hint} role="status" data-state={state}>{hint}</p>
  </div>
}

export default function LoginDialog() {
  const [open, setOpen] = useState<false | 'login' | 'expired'>(false)
  useEffect(() => {
    let alive = true, wasLogin = false, warned = false
    const show = () => setOpen((o) => o || 'login')
    addEventListener('app:login', show)
    getMe().then((me) => { wasLogin = me.isLogin; if (alive && !me.isLogin && !IS_PLAYER) show() }).catch(() => {})
    // 接口返回未登录时主进程会推送；本来就没登录的不用反复提醒
    const offExpired = window.bili.on('auth:expired', () => {
      if (!wasLogin || warned) return
      warned = true; setOpen('expired')
    })
    const offChanged = window.bili.on('auth:changed', () => { warned = false; getMe().then((me) => { wasLogin = me.isLogin }).catch(() => {}) })
    return () => { alive = false; removeEventListener('app:login', show); offExpired(); offChanged() }
  }, [])
  return <Dialog open={!!open} title={open === 'expired' ? '登录已过期，请重新扫码' : '扫码登录'} width={400} onClose={() => setOpen(false)}>
    {open && <Qr onDone={() => { setOpen(false); toast('登录成功') }} />}
  </Dialog>
}
