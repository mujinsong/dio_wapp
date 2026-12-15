import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { createWebLoginQRCode, loginWithPassword, pollWebLogin, registerAccount } from '../lib/api'
import { formatRemainingMs, validatePasswordInput, validateUsernameInput } from '../lib/format'
import type { WebLoginQRCodeDTO } from '../lib/types'

type LoginTab = 'password' | 'register' | 'qr'

export function LoginPage() {
  const { token, applyLoginResult } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const redirectTo = ((location.state as { from?: string } | null)?.from) || '/'

  const [tab, setTab] = useState<LoginTab>('password')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [nickname, setNickname] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const [qrData, setQrData] = useState<WebLoginQRCodeDTO | null>(null)
  const [qrStatus, setQrStatus] = useState<'loading' | 'pending' | 'expired' | 'error'>('loading')
  const [qrCountdown, setQrCountdown] = useState('--:--')
  const qrAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (token) {
      navigate(redirectTo, { replace: true })
    }
  }, [token, navigate, redirectTo])

  const loadQRCode = useCallback(async () => {
    qrAbortRef.current?.abort()
    setQrStatus('loading')
    setError('')
    try {
      const qr = await createWebLoginQRCode()
      setQrData(qr)
      setQrStatus('pending')
    } catch (err) {
      setQrStatus('error')
      setError((err as Error).message || '二维码获取失败')
    }
  }, [])

  useEffect(() => {
    if (tab !== 'qr') {
      qrAbortRef.current?.abort()
      return
    }
    void loadQRCode()
    return () => {
      qrAbortRef.current?.abort()
    }
  }, [tab, loadQRCode])

  useEffect(() => {
    if (tab !== 'qr' || qrStatus !== 'pending' || !qrData) return

    const updateCountdown = () => {
      const remaining = new Date(qrData.expires_at).getTime() - Date.now()
      if (remaining <= 0) {
        setQrCountdown('00:00')
        setQrStatus('expired')
      } else {
        setQrCountdown(formatRemainingMs(remaining))
      }
    }
    updateCountdown()
    const timer = window.setInterval(updateCountdown, 1000)

    let stopped = false
    const poll = async () => {
      if (stopped) return
      const controller = new AbortController()
      qrAbortRef.current = controller
      try {
        const res = await pollWebLogin(qrData.ticket, controller.signal)
        if (stopped) return
        if (res.status === 'confirmed' && res.token && res.user) {
          applyLoginResult({ token: res.token, expires_in: res.expires_in || 604800, user: res.user })
          navigate(redirectTo, { replace: true })
          return
        }
        if (res.status === 'expired') {
          setQrStatus('expired')
        }
      } catch (err) {
        if ((err as { code?: string }).code === 'aborted' || stopped) return
        const code = (err as { code?: string }).code
        if (code === 'web_login_expired' || code === 'web_login_not_found') {
          setQrStatus('expired')
        } else {
          setError((err as Error).message || '轮询登录状态失败')
        }
      }
    }

    const pollTimer = window.setInterval(() => {
      void poll()
    }, 2000)

    return () => {
      stopped = true
      window.clearInterval(timer)
      window.clearInterval(pollTimer)
      qrAbortRef.current?.abort()
    }
  }, [tab, qrStatus, qrData, applyLoginResult, navigate, redirectTo])

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    const trimmedUser = username.trim()
    if (!trimmedUser || !password) {
      setError('请输入用户名和密码')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const res = await loginWithPassword({ username: trimmedUser, password })
      applyLoginResult(res)
      navigate(redirectTo, { replace: true })
    } catch (err) {
      setError((err as Error).message || '登录失败')
    } finally {
      setSubmitting(false)
    }
  }

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    const userErr = validateUsernameInput(username)
    if (userErr) {
      setError(userErr)
      return
    }
    const passErr = validatePasswordInput(password)
    if (passErr) {
      setError(passErr)
      return
    }
    if (password !== confirmPassword) {
      setError('两次输入的密码不一致')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const res = await registerAccount({
        username: username.trim().toLowerCase(),
        password,
        nickname: nickname.trim()
      })
      applyLoginResult(res)
      navigate(redirectTo, { replace: true })
    } catch (err) {
      setError((err as Error).message || '注册失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-brand">
          <div className="brand-badge">D</div>
          <div>
            <div className="login-brand-title">DIO POINTS 会员端</div>
            <div className="login-brand-sub">积分查询 · 兑换商品 · 核销凭证</div>
          </div>
        </div>

        <div className="segmented" role="tablist">
          <button
            type="button"
            className={tab === 'password' ? 'active' : ''}
            onClick={() => {
              setTab('password')
              setError('')
            }}
          >
            账号登录
          </button>
          <button
            type="button"
            className={tab === 'register' ? 'active' : ''}
            onClick={() => {
              setTab('register')
              setError('')
            }}
          >
            注册账号
          </button>
          <button
            type="button"
            className={tab === 'qr' ? 'active' : ''}
            onClick={() => {
              setTab('qr')
              setError('')
            }}
          >
            小程序扫码
          </button>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        {tab === 'password' && (
          <form onSubmit={handlePasswordSubmit}>
            <div className="field">
              <label htmlFor="login-username">用户名</label>
              <input
                id="login-username"
                className="input"
                autoComplete="username"
                placeholder="请输入用户名（小写字母/数字/_.-）"
                value={username}
                onChange={e => setUsername(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="login-password">密码</label>
              <input
                id="login-password"
                type="password"
                className="input"
                autoComplete="current-password"
                placeholder="请输入密码"
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary btn-full" disabled={submitting}>
              {submitting ? '登录中...' : '登录'}
            </button>
            <p className="page-subtitle" style={{ marginTop: 12, textAlign: 'center' }}>
              已有小程序账号可在小程序中「扫码登录网页端」并绑定密码
            </p>
          </form>
        )}

        {tab === 'register' && (
          <form onSubmit={handleRegisterSubmit}>
            <div className="field">
              <label htmlFor="reg-username">用户名</label>
              <input
                id="reg-username"
                className="input"
                autoComplete="username"
                placeholder="3~32位，以字母/数字开头，支持 _ . -"
                value={username}
                onChange={e => setUsername(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="reg-nickname">昵称（选填）</label>
              <input
                id="reg-nickname"
                className="input"
                maxLength={32}
                placeholder="用于展示的会员昵称"
                value={nickname}
                onChange={e => setNickname(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="reg-password">密码</label>
              <input
                id="reg-password"
                type="password"
                className="input"
                autoComplete="new-password"
                placeholder="8~72位，需同时包含字母与数字"
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="reg-confirm">确认密码</label>
              <input
                id="reg-confirm"
                type="password"
                className="input"
                autoComplete="new-password"
                placeholder="请再次输入密码"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary btn-full" disabled={submitting}>
              {submitting ? '注册中...' : '立即注册并登录'}
            </button>
          </form>
        )}

        {tab === 'qr' && (
          <div style={{ textAlign: 'center' }}>
            <p className="page-subtitle">
              打开微信小程序，在「首页」或「会员资料」点击「扫码登录网页端」
            </p>
            <div className="qr-frame">
              {qrStatus === 'loading' && <span className="page-subtitle">正在生成二维码...</span>}
              {qrStatus === 'pending' && qrData && <img src={qrData.qr_image} alt="小程序扫码登录二维码" />}
              {(qrStatus === 'expired' || qrStatus === 'error') && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void loadQRCode()}>
                  刷新二维码
                </button>
              )}
            </div>
            <div className="page-subtitle tabular">
              {qrStatus === 'pending' && `等待微信扫码确认 · 剩余有效时间 ${qrCountdown}`}
              {qrStatus === 'expired' && '二维码已过期，请点击刷新'}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
