import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ConfirmModal } from '../components/ConfirmModal'
import { RecoveryModal } from '../components/RecoveryModal'
import { useAuth } from '../context/AuthContext'
import { useExchangeFlow } from '../hooks/useExchangeFlow'
import { listGoods, listShopGroups } from '../lib/api'
import { formatDateTime, isGoodsBuyable, isSalePendingStart, safeImageUrl } from '../lib/format'
import type { GoodsDTO, ShopGroupDTO } from '../lib/types'

export function ShopPage() {
  const { user } = useAuth()
  const [groups, setGroups] = useState<ShopGroupDTO[]>([])
  const [selectedGroupId, setSelectedGroupId] = useState<number>(0)
  const [goods, setGoods] = useState<GoodsDTO[]>([])
  const [keyword, setKeyword] = useState('')
  const [onlyBuyable, setOnlyBuyable] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [brokenImages, setBrokenImages] = useState<Record<number, boolean>>({})

  const loadShopData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [groupList, goodsList] = await Promise.all([listShopGroups(), listGoods(selectedGroupId)])
      setGroups(groupList)
      if (selectedGroupId > 0 && !groupList.some(g => g.id === selectedGroupId)) {
        setSelectedGroupId(0)
      }
      setGoods(goodsList)
    } catch (err) {
      setError((err as Error).message || '商品加载失败')
    } finally {
      setLoading(false)
    }
  }, [selectedGroupId])

  useEffect(() => {
    void loadShopData()
  }, [loadShopData])

  const flow = useExchangeFlow(loadShopData)

  const filteredGoods = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    return goods.filter(item => {
      if (selectedGroupId > 0 && item.group_id !== selectedGroupId) return false
      if (onlyBuyable && !isGoodsBuyable(item)) return false
      if (q) {
        const hay = `${item.name} ${item.description} ${item.group_name}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [goods, selectedGroupId, onlyBuyable, keyword])

  return (
    <div>
      {flow.toast && <div className="toast-banner">{flow.toast}</div>}

      <div className="page-header">
        <div>
          <h1 className="page-title">积分商店</h1>
          <p className="page-subtitle tabular">当前可用积分：{user?.points_balance ?? 0} PTS</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => void loadShopData()}>
          刷新列表
        </button>
      </div>

      {flow.pendingOps.length > 0 && (
        <div className="alert alert-warn">
          <div>
            <strong>有 {flow.pendingOps.length} 笔兑换请求尚未确认结果</strong>
            <div style={{ fontSize: 12, marginTop: 2 }}>
              点击核对原订单状态，避免网络超时后重复下单：{flow.pendingOps[0].goodsName}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void flow.inspectPendingOp(flow.pendingOps[0])}
          >
            立即核对
          </button>
        </div>
      )}

      {groups.length > 0 && (
        <div className="tabs">
          <button
            type="button"
            className={`tab-btn ${selectedGroupId === 0 ? 'active' : ''}`}
            onClick={() => setSelectedGroupId(0)}
          >
            全部团体
          </button>
          {groups.map(group => (
            <button
              key={group.id}
              type="button"
              className={`tab-btn ${selectedGroupId === group.id ? 'active' : ''}`}
              onClick={() => setSelectedGroupId(group.id)}
            >
              {group.name}
            </button>
          ))}
        </div>
      )}

      <div className="shop-toolbar">
        <input
          className="input shop-search"
          placeholder="搜索商品名称、团体或描述..."
          value={keyword}
          onChange={e => setKeyword(e.target.value)}
        />
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
          <input type="checkbox" checked={onlyBuyable} onChange={e => setOnlyBuyable(e.target.checked)} />
          仅看可兑换
        </label>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {flow.exchangeError && <div className="alert alert-error">{flow.exchangeError}</div>}

      {loading ? (
        <div className="card empty-state">正在加载在售商品...</div>
      ) : filteredGoods.length === 0 ? (
        <div className="card empty-state">暂无符合条件的商品</div>
      ) : (
        <div className="goods-grid">
          {filteredGoods.map(item => {
            const imgSrc = brokenImages[item.id] ? '' : safeImageUrl(item.image_url)
            const pendingStart = isSalePendingStart(item)
            const buyable = isGoodsBuyable(item)
            let buttonLabel = '立即兑换'
            if (pendingStart) buttonLabel = '待开售'
            else if (item.sold_out || item.stock <= 0) buttonLabel = '已兑完'
            else if (item.limit_reached) buttonLabel = '已达限购'
            else if (item.points_balance < item.price_points) buttonLabel = '积分不足'

            return (
              <article key={item.id} className="goods-card">
                <Link to={`/goods/${item.id}`} className="goods-cover">
                  {imgSrc ? (
                    <img
                      src={imgSrc}
                      alt={item.name}
                      onError={() => setBrokenImages(prev => ({ ...prev, [item.id]: true }))}
                    />
                  ) : (
                    <span className="goods-cover-fallback">DIO</span>
                  )}
                </Link>

                <div className="goods-body">
                  <div className="goods-meta-row">
                    <span>{item.group_name}</span>
                    <span className="tabular">余 {item.stock} 件</span>
                  </div>
                  <Link to={`/goods/${item.id}`} className="goods-name">
                    {item.name}
                  </Link>
                  {item.description && <div className="goods-desc">{item.description}</div>}
                  {pendingStart && item.sale_starts_at && (
                    <span className="badge badge-pending">开售：{formatDateTime(item.sale_starts_at)}</span>
                  )}
                  {item.purchase_limit_per_user > 0 && (
                    <div style={{ fontSize: 12, color: 'var(--muted)' }} className="tabular">
                      限购 {item.user_exchange_count}/{item.purchase_limit_per_user}（{item.purchase_limit_hours}h）
                    </div>
                  )}

                  <div className="goods-foot">
                    <div className="goods-price tabular">
                      {item.price_points}
                      <span>PTS</span>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <Link to={`/goods/${item.id}`} className="btn btn-secondary btn-sm">
                        详情
                      </Link>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={!buyable}
                        onClick={() => {
                          flow.setExchangeError('')
                          flow.setConfirmGoods(item)
                        }}
                      >
                        {buttonLabel}
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      <ConfirmModal
        open={Boolean(flow.confirmGoods)}
        title="确认兑换商品"
        confirmText="确认兑换"
        loading={flow.submitting}
        onCancel={() => flow.setConfirmGoods(null)}
        onConfirm={() => void flow.submitExchange()}
      >
        {flow.confirmGoods && (
          <div>
            <div>
              商品名称：<strong>{flow.confirmGoods.name}</strong>
            </div>
            <div style={{ marginTop: 6 }} className="tabular">
              所需积分：<strong>{flow.confirmGoods.price_points} PTS</strong>
            </div>
            <div style={{ marginTop: 6, color: 'var(--muted)', fontSize: 13 }}>
              兑换成功后将生成待核销订单，请在核销有效期内向工作人员出示核销码。
            </div>
          </div>
        )}
      </ConfirmModal>

      <RecoveryModal
        state={flow.recoveryState}
        summaryText={flow.recoverySummaryText}
        onClose={() => flow.setRecoveryState(null)}
        onDismiss={flow.dismissRecoveredOp}
      />
    </div>
  )
}
