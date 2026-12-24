/** 手机端推荐的扫码授权 */
import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import type { QrPoll } from '@shared/ipc'
import { Button, Dialog, Skeleton, toast } from '@/ui'
import { clean } from './store'
import s from './home.module.css'

export function AppLogin({ onClose }: { onClose(): void }) {
  const [round, again] = useState(0)
  const [src, setSrc] = useState('')
  const [st, setSt] = useState<QrPoll>({ state: 'waiting' })
  useEffect(() => {
    let live = true, t = 0
    setSrc(''); setSt({ state: 'waiting' })
    void (async () => {
      try {
        const { url, key } = await window.bili.invoke<{ url: string; key: string }>('feed:qrStart')
        const img = await QRCode.toDataURL(url, { margin: 1, width: 400 })
        if (!live) return
        setSrc(img)
        const poll = async () => {
          const r = await window.bili.invoke<QrPoll>('feed:qrPoll', key)
          if (!live) return
          if (r.state === 'done') { toast('手机端推荐已启用'); onClose(); return }
          setSt(r)
          if (r.state !== 'expired') t = window.setTimeout(poll, 2000)
        }
        t = window.setTimeout(poll, 2000)
      } catch (e) { if (live) setSt({ state: 'error', message: clean(e).message }) }
    })()
    return () => { live = false; clearTimeout(t) }
  }, [round])
  const dead = st.state === 'expired' || (st.state === 'error' && !src)
  return <Dialog open onClose={onClose} title="启用手机端推荐" width={380}>
    <div className={s.qr}>
      <div className={s.code}>{src ? <img src={src} alt="登录二维码" data-dim={dead || undefined} /> : !dead && <Skeleton w="100%" h="100%" style={{ borderRadius: 'var(--r-md)' }} />}{dead && <Button onClick={() => again(round + 1)}>重新获取</Button>}</div>
      <p role="status">{st.state === 'scanned' ? '已扫码，在手机上确认' : st.state === 'expired' ? '二维码已过期' : st.state === 'error' ? st.message : '用 B 站手机客户端扫码'}</p>
      <p className={s.hint}>首页会改用手机端的推荐，和你手机上看到的更接近。授权只保存在本机。</p>
    </div>
  </Dialog>
}
