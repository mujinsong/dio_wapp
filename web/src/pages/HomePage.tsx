import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { listOrders } from '../lib/api'
import { copyText, displayNameForUser, greetingByHour } from '../lib/format'

export function HomePage() {
  const { user, refreshing, refreshMe } = useAuth()
  const [pendingOrders, setPendingOrders] = useState<number>(0)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let active = true
    void listOrders('pending', 0, 1)
      .then(page => {
        if (active) setPendingOrders(page.pending_count || 0)
      })
      .catch(() => {
        // Ignore non-critical badge count error
      })
    return () => {
      active = false
    }
  }, [user?.id])

  const handleRefresh = async () => {
    setError('')
    try {
      const [, orderPage] = await Promise.allSettled([refreshMe(), listOrders('pending', 0, 1)])
      if (orderPage.status === 'fulfilled') {
        setPendingOrders(orderPage.value.pending_count || 0)
      }
    } catch (err) {
      setError((err as Error).message || '刷新失败')
    }
  }

  const handleCopyMember = async () => {
    if (!user?.id) return
    const ok = await copyText(String(user.id))
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    }
  }

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}

      <section className="ticket-hero">
        <div className="hero-top">
          <div>
            <div className="hero-greeting">
              {greetingByHour()}，{displayNameForUser(user)}
            </div>
            <div className="hero-member" onClick={() => void handleCopyMember()} role="button" tabIndex={0}>
              MEMBER NO. {user?.id || '-'} · {copied ? '已复制' : '点击复制'}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
          >
            {refreshing ? '刷新中...' : '刷新积分'}
          </button>
        </div>

        <div className="hero-points-label">AVAILABLE POINTS · 可用积分</div>
        <div className="hero-points-row">
          <div className="hero-points-value tabular">{user?.points_balance ?? 0}</div>
          <div className="hero-points-unit">PTS</div>
        </div>
      </section>

      <div className="page-header">
        <div>
          <h2 className="page-title" style={{ fontSize: 18 }}>
            会员服务
          </h2>
          <p className="page-subtitle">出示身份码加分、在线兑换商品或查看核销订单</p>
        </div>
      </div>

      <section className="service-grid">
        <Link to="/identity-qr" className="service-tile">
          <div className="service-tile-title">我的身份码</div>
          <div className="service-tile-sub">给现场工作人员扫码加积分</div>
        </Link>

        <Link to="/shop" className="service-tile">
          <div className="service-tile-title">积分商店</div>
          <div className="service-tile-sub">浏览在售商品并提交兑换</div>
        </Link>

        <Link to="/orders" className="service-tile">
          <div className="row-between">
            <span className="service-tile-title">我的兑换</span>
            {pendingOrders > 0 && <span className="badge badge-pending tabular">{pendingOrders} 待核销</span>}
          </div>
          <div className="service-tile-sub">查看核销码、取消待核销订单</div>
        </Link>

        <Link to="/ledgers" className="service-tile">
          <div className="service-tile-title">积分明细</div>
          <div className="service-tile-sub">查看入账、兑换扣分和退款记录</div>
        </Link>
      </section>
    </div>
  )
}
