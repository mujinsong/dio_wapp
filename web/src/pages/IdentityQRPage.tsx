import { useCallback, useEffect, useState } from 'react'
import { createIdentityQRCode } from '../lib/api'
import { formatRemainingMs } from '../lib/format'
import type { IdentityQRCodeDTO } from '../lib/types'

export function IdentityQRPage() {
  const [qr, setQr] = useState<IdentityQRCodeDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [countdown, setCountdown] = useState('--:--')
  const [expired, setExpired] = useState(false)

  const loadQR = useCallback(async () => {
    setLoading(true)
    setError('')
    setExpired(false)
    try {
      const next = await createIdentityQRCode()
      setQr(next)
    } catch (err) {
      setError((err as Error).message || '身份二维码生成失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadQR()
  }, [loadQR])

  useEffect(() => {
    if (!qr?.expires_at) return
    const update = () => {
      const remaining = new Date(qr.expires_at).getTime() - Date.now()
      if (remaining <= 0) {
        setCountdown('00:00')
        setExpired(true)
      } else {
        setCountdown(formatRemainingMs(remaining))
        setExpired(false)
      }
    }
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [qr])

  return (
    <div className="card qr-card">
      <h1 className="page-title">我的会员身份码</h1>
      <p className="page-subtitle">请向现场工作人员出示此二维码用于购券/发放积分，5 分钟内有效且一次性生效</p>

      {error && (
        <div className="alert alert-error" style={{ marginTop: 16 }}>
          {error}
        </div>
      )}

      <div className="qr-frame">
        {loading && <span className="page-subtitle">生成中...</span>}
        {!loading && qr && !expired && <img src={qr.qr_image} alt="会员身份二维码" />}
        {!loading && expired && <span className="page-subtitle">二维码已过期，请点击下方刷新</span>}
      </div>

      <div className="page-subtitle tabular" style={{ marginBottom: 16 }}>
        {expired ? '已失效' : `剩余有效时间 ${countdown}`}
      </div>

      <button type="button" className="btn btn-primary btn-full" disabled={loading} onClick={() => void loadQR()}>
        {loading ? '刷新中...' : '刷新身份二维码'}
      </button>
    </div>
  )
}
