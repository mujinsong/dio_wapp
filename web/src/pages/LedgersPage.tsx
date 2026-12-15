import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { listMyLedgers } from '../lib/api'
import { formatDateTime, ledgerTitle } from '../lib/format'
import type { PointLedgerDTO } from '../lib/types'

type LedgerFilter = 'all' | 'income' | 'expense'

export function LedgersPage() {
  const { user, refreshMe } = useAuth()
  const [filter, setFilter] = useState<LedgerFilter>('all')
  const [items, setItems] = useState<PointLedgerDTO[]>([])
  const [cursor, setCursor] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')

  const loadPage = useCallback(async (reset: boolean, nextCursor = 0) => {
    if (reset) setLoading(true)
    else setLoadingMore(true)
    setError('')
    try {
      const page = await listMyLedgers(reset ? 0 : nextCursor, 20)
      setCursor(page.next_cursor || 0)
      setHasMore(Boolean(page.has_more))
      setItems(prev => (reset ? page.items || [] : [...prev, ...(page.items || [])]))
    } catch (err) {
      setError((err as Error).message || '积分明细加载失败')
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }, [])

  const handleRefresh = useCallback(async () => {
    await Promise.allSettled([refreshMe(), loadPage(true, 0)])
  }, [refreshMe, loadPage])

  useEffect(() => {
    void loadPage(true, 0)
  }, [loadPage])

  const visibleItems = useMemo(() => {
    if (filter === 'income') return items.filter(item => item.delta_points > 0)
    if (filter === 'expense') return items.filter(item => item.delta_points < 0)
    return items
  }, [items, filter])

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">积分明细</h1>
          <p className="page-subtitle tabular">当前余额：{user?.points_balance ?? 0} PTS</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => void handleRefresh()}>
          刷新
        </button>
      </div>

      <div className="tabs">
        <button type="button" className={`tab-btn ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
          全部
        </button>
        <button type="button" className={`tab-btn ${filter === 'income' ? 'active' : ''}`} onClick={() => setFilter('income')}>
          收入
        </button>
        <button type="button" className={`tab-btn ${filter === 'expense' ? 'active' : ''}`} onClick={() => setFilter('expense')}>
          支出
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <div className="card empty-state">正在加载积分流水...</div>
      ) : visibleItems.length === 0 ? (
        <div className="card empty-state">暂无匹配的积分变动记录</div>
      ) : (
        <div className="list-stack">
          {visibleItems.map(item => {
            const positive = item.delta_points >= 0
            return (
              <div key={item.id} className="card list-card">
                <div className="row-between">
                  <strong>{ledgerTitle(item)}</strong>
                  <span
                    className="tabular"
                    style={{
                      fontSize: 18,
                      fontWeight: 900,
                      color: positive ? 'var(--green)' : 'var(--ink)'
                    }}
                  >
                    {positive ? `+${item.delta_points}` : item.delta_points}
                  </span>
                </div>
                <div className="row-between" style={{ fontSize: 13, color: 'var(--muted)' }}>
                  <span>{item.group_name || item.agency_name || '事务所积分'}</span>
                  <span className="tabular">变动后余额 {item.after_points} PTS</span>
                </div>
                <div className="row-between" style={{ fontSize: 12, color: 'var(--muted)' }}>
                  <span>{item.remark || '无备注'}</span>
                  <span className="tabular">{formatDateTime(item.created_at)}</span>
                </div>
              </div>
            )
          })}

          {hasMore && (
            <button
              type="button"
              className="btn btn-secondary btn-full"
              disabled={loadingMore}
              onClick={() => void loadPage(false, cursor)}
            >
              {loadingMore ? '加载中...' : '加载更多'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
