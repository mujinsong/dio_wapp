import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { setOrChangePassword, updateProfile } from '../lib/api'
import { copyText, displayNameForUser, validatePasswordInput, validateUsernameInput } from '../lib/format'

export function ProfilePage() {
  const { user, refreshing, refreshMe, setUser, logout } = useAuth()
  const [nickname, setNickname] = useState(user?.nickname || '')
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileMsg, setProfileMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  const [username, setUsername] = useState(user?.username || '')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [copiedMemberNo, setCopiedMemberNo] = useState(false)

  useEffect(() => {
    setNickname(user?.nickname || '')
    if (user?.username) {
      setUsername(user.username)
    }
  }, [user?.nickname, user?.username])

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (profileSaving) return
    const trimmed = nickname.trim()
    if (!trimmed || trimmed.length > 32) {
      setProfileMsg({ type: 'error', text: '昵称需为 1 至 32 个字' })
      return
    }
    setProfileSaving(true)
    setProfileMsg(null)
    try {
      const updated = await updateProfile(trimmed)
      setUser(updated)
      setProfileMsg({ type: 'success', text: '昵称已更新' })
    } catch (err) {
      setProfileMsg({ type: 'error', text: (err as Error).message || '资料更新失败' })
    } finally {
      setProfileSaving(false)
    }
  }

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (passwordSaving || !user) return

    if (!user.has_password) {
      const userErr = validateUsernameInput(username)
      if (userErr) {
        setPasswordMsg({ type: 'error', text: userErr })
        return
      }
    } else if (!currentPassword) {
      setPasswordMsg({ type: 'error', text: '请输入当前密码' })
      return
    }

    const passErr = validatePasswordInput(newPassword)
    if (passErr) {
      setPasswordMsg({ type: 'error', text: passErr })
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordMsg({ type: 'error', text: '两次输入的新密码不一致' })
      return
    }

    setPasswordSaving(true)
    setPasswordMsg(null)
    try {
      const updated = await setOrChangePassword({
        username: user.has_password ? undefined : username.trim().toLowerCase(),
        current_password: user.has_password ? currentPassword : undefined,
        new_password: newPassword
      })
      setUser(updated)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordMsg({
        type: 'success',
        text: user.has_password ? '密码修改成功' : '已绑定账号密码，后续可直接使用用户名和密码登录网页端'
      })
    } catch (err) {
      setPasswordMsg({ type: 'error', text: (err as Error).message || '密码设置失败' })
    } finally {
      setPasswordSaving(false)
    }
  }

  const handleCopyId = async () => {
    if (!user?.id) return
    const ok = await copyText(String(user.id))
    if (ok) {
      setCopiedMemberNo(true)
      window.setTimeout(() => setCopiedMemberNo(false), 1800)
    }
  }

  return (
    <div className="list-stack">
      <div className="card">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <div>
            <h1 className="page-title" style={{ fontSize: 20 }}>
              {displayNameForUser(user)}
            </h1>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {user?.has_wechat ? (
                <span className="badge badge-success">微信已绑定</span>
              ) : (
                <span className="badge badge-canceled">网页注册账号</span>
              )}
              {user?.has_password ? (
                <span className="badge badge-normal">已设密码登录</span>
              ) : (
                <span className="badge badge-pending">未设置密码</span>
              )}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={refreshing}
            onClick={() => void refreshMe()}
          >
            {refreshing ? '刷新中...' : '刷新资料'}
          </button>
        </div>

        <div className="kv-list">
          <div className="kv-row">
            <span className="kv-key">用户编号</span>
            <span className="kv-val tabular">
              NO. {user?.id || '-'}{' '}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleCopyId()}>
                {copiedMemberNo ? '已复制' : '复制'}
              </button>
            </span>
          </div>
          <div className="kv-row">
            <span className="kv-key">当前积分</span>
            <span className="kv-val tabular">{user?.points_balance ?? 0} PTS</span>
          </div>
          {user?.username && (
            <div className="kv-row">
              <span className="kv-key">登录用户名</span>
              <span className="kv-val">{user.username}</span>
            </div>
          )}
          <div className="kv-row">
            <span className="kv-key">账户状态</span>
            <span className="kv-val">{user?.status === 'normal' ? '正常' : user?.status || '-'}</span>
          </div>
        </div>
      </div>

      <form className="card" onSubmit={handleSaveProfile}>
        <h2 className="page-title" style={{ fontSize: 17, marginBottom: 12 }}>
          修改展示昵称
        </h2>
        {profileMsg && (
          <div className={`alert ${profileMsg.type === 'success' ? 'alert-success' : 'alert-error'}`}>{profileMsg.text}</div>
        )}
        <div className="field">
          <label htmlFor="profile-nickname">会员昵称</label>
          <input
            id="profile-nickname"
            className="input"
            maxLength={32}
            value={nickname}
            onChange={e => setNickname(e.target.value)}
            placeholder="请输入 1 至 32 字昵称"
          />
        </div>
        <button type="submit" className="btn btn-primary" disabled={profileSaving}>
          {profileSaving ? '保存中...' : '保存昵称'}
        </button>
      </form>

      <form className="card" onSubmit={handleSavePassword}>
        <h2 className="page-title" style={{ fontSize: 17, marginBottom: 4 }}>
          {user?.has_password ? '修改登录密码' : '绑定账号与密码'}
        </h2>
        <p className="page-subtitle" style={{ marginBottom: 14 }}>
          {user?.has_password
            ? '设置新密码后，可使用绑定用户名配合新密码从网页端登录。'
            : '为当前微信账号绑定用户名和密码后，无需扫码也能直接从网页端登录并同步积分与订单。'}
        </p>

        {passwordMsg && (
          <div className={`alert ${passwordMsg.type === 'success' ? 'alert-success' : 'alert-error'}`}>
            {passwordMsg.text}
          </div>
        )}

        {!user?.has_password && (
          <div className="field">
            <label htmlFor="bind-username">设置登录用户名</label>
            <input
              id="bind-username"
              className="input"
              placeholder="3~32位，以字母/数字开头，支持 _ . -"
              value={username}
              onChange={e => setUsername(e.target.value)}
            />
          </div>
        )}

        {user?.has_password && (
          <div className="field">
            <label htmlFor="cur-password">当前密码</label>
            <input
              id="cur-password"
              type="password"
              className="input"
              autoComplete="current-password"
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="new-password">{user?.has_password ? '新密码' : '设置密码'}</label>
          <input
            id="new-password"
            type="password"
            className="input"
            autoComplete="new-password"
            placeholder="8~72位，需同时包含字母和数字"
            value={newPassword}
            onChange={e => setNewPassword(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="confirm-new-password">确认密码</label>
          <input
            id="confirm-new-password"
            type="password"
            className="input"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={e => setConfirmPassword(e.target.value)}
          />
        </div>

        <button type="submit" className="btn btn-primary" disabled={passwordSaving}>
          {passwordSaving ? '提交中...' : user?.has_password ? '修改密码' : '绑定账号密码'}
        </button>
      </form>

      <div className="card">
        <button type="button" className="btn btn-danger btn-full" onClick={logout}>
          退出当前账号
        </button>
      </div>
    </div>
  )
}
