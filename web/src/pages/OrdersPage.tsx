import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { RecoveryModal } from '../components/RecoveryModal'
import { useExchangeFlow } from '../hooks/useExchangeFlow'
import { listOrders } from '../lib/api'
import { formatDateTime, orderStatusLabel } from '../lib/format'
import type { ExchangeOrderDTO } from '../lib/types'

const ORDER_TABS = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待核销' },
  { key: 'redeemed', label: '已核销' },
  { key: 'canceled', label: '已取消' },
  { key: 'expired', label: '已过期' }
]

export function OrdersPage() {
  const [status, setStatus] = useState('all')
  const [items, setItems] = useState<ExchangeOrderDTO[]>([])
  const [cursor, setCursor] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [pendingCount, setPendingCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')

  const loadOrders = useCallback(
    async (reset: boolean, nextCursor = 0) => {
      if (reset) {
        setLoading(true)
      } else {
        setLoadingMore(true)
      }
      setError('')
      try {
        const page = await listOrders(status, reset ? 0 : nextCursor, 20)
        setPendingCount(page.pending_count || 0)
        setCursor(page.next_cursor || 0)
        setHasMore(Boolean(page.has_more))
        setItems(prev => (reset ? page.items || [] : [...prev, ...(page.items || [])]))
      } catch (err) {
        setError((err as Error).message || '兑换订单加载失败')
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [status]
  )

  useEffect(() => {
    void loadOrders(true, 0)
  }, [loadOrders])

  const flow = useExchangeFlow(() => loadOrders(true, 0))

  return (
    <div>
      {flow.toast && <div className="toast-banner">{flow.toast}</div>}

      <div className="page-header">
        <div>
          <h1 className="page-title">我的兑换订单</h1>
          <p className="page-subtitle tabular">
            {pendingCount > 0 ? `当前有 ${pendingCount} 笔订单待现场核销` : '点击订单可查看核销二维码或取消待核销订单'}
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => void loadOrders(true, 0)}>
          刷新
        </button>
      </div>

      {flow.pendingOps.length > 0 && (
        <div className="alert alert-warn">
          <div>
            <strong>发现 {flow.pendingOps.length} 笔未确认的兑换请求</strong>
            <div style={{ fontSize: 12, marginTop: 2 }}>
              商品：{flow.pendingOps[0].goodsName}（若已在下方列表看到订单，可核对后清理）
            </div>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void flow.inspectPendingOp(flow.pendingOps[0])}>
            核对原请求
          </button>
        </div>
      )}

      <div className="tabs">
        {ORDER_TABS.map(tab => (
          <button
            key={tab.key}
            type="button"
            className={`tab-btn ${status === tab.key ? 'active' : ''}`}
            onClick={() => setStatus(tab.key)}
          >
            {tab.label}
            {tab.key === 'pending' && pendingCount > 0 ? ` (${pendingCount})` : ''}
          </button>
        ))}
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <div className="card empty-state">正在加载订单...</div>
      ) : items.length === 0 ? (
        <div className="card empty-state">
          暂无兑换订单
          <div style={{ marginTop: 12 }}>
            <Link to="/shop" className="btn btn-primary btn-sm">
              去积分商店看看
            </Link>
          </div>
        </div>
      ) : (
        <div className="list-stack">
          {items.map(order => (
            <Link key={order.id} to={`/orders/${order.id}`} className="card list-card">
              <div className="row-between">
                <strong>{order.goods_name}</strong>
                <span className={`badge badge-${order.status}`}>{orderStatusLabel(order.status)}</span>
              </div>
              <div className="row-between" style={{ fontSize: 13, color: 'var(--muted)' }}>
                <span className="tabular">单号 {order.order_no}</span>
                <span className="tabular" style={{ color: 'var(--ink)', fontWeight: 800 }}>
                  -{order.points_cost} PTS
                </span>
              </div>
              <div className="row-between" style={{ fontSize: 12, color: 'var(--muted)' }}>
                <span>{order.group_name}</span>
                <span className="tabular">{formatDateTime(order.created_at)}</span>
              </div>
            </Link>
          ))}

          {hasMore && (
            <button
              type="button"
              className="btn btn-secondary btn-full"
              disabled={loadingMore}
              onClick={() => void loadOrders(false, cursor)}
            >
              {loadingMore ? '加载中...' : '加载更多'}
            </button>
          )}
        </div>
      )}

      <RecoveryModal
        state={flow.recoveryState}
        summaryText={flow.recoverySummaryText}
        onClose={() => flow.setRecoveryState(null)}
        onDismiss={flow.dismissRecoveredOp}
      />
    </div>
  )
}
