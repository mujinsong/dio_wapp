import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ConfirmModal } from '../components/ConfirmModal'
import { RecoveryModal } from '../components/RecoveryModal'
import { useExchangeFlow } from '../hooks/useExchangeFlow'
import { getGoods } from '../lib/api'
import { formatDateTime, isGoodsBuyable, isSalePendingStart, safeImageUrl } from '../lib/format'
import type { GoodsDTO } from '../lib/types'

export function GoodsDetailPage() {
  const { id } = useParams()
  const goodsId = Number(id || 0)

  const [goods, setGoods] = useState<GoodsDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [imgFailed, setImgFailed] = useState(false)

  const loadDetail = useCallback(async () => {
    if (!goodsId) {
      setError('商品编号无效')
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const detail = await getGoods(goodsId)
      setGoods(detail)
      setImgFailed(false)
    } catch (err) {
      setError((err as Error).message || '商品信息加载失败')
    } finally {
      setLoading(false)
    }
  }, [goodsId])

  useEffect(() => {
    void loadDetail()
  }, [loadDetail])

  const flow = useExchangeFlow(loadDetail)
  const matchingPending = flow.pendingOps.find(op => op.goodsId === goodsId) || null
  const imgSrc = !imgFailed && goods ? safeImageUrl(goods.image_url) : ''

  return (
    <div>
      {flow.toast && <div className="toast-banner">{flow.toast}</div>}

      <div className="page-header">
        <Link to="/shop" className="btn btn-secondary btn-sm">
          ← 返回商店
        </Link>
        <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => void loadDetail()}>
          刷新
        </button>
      </div>

      {matchingPending && (
        <div className="alert alert-warn">
          <span>该商品有一笔待核对兑换请求，建议先核对后再试</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void flow.inspectPendingOp(matchingPending)}>
            核对结果
          </button>
        </div>
      )}

      {error && <div className="alert alert-error">{error}</div>}
      {flow.exchangeError && <div className="alert alert-error">{flow.exchangeError}</div>}

      {loading ? (
        <div className="card empty-state">正在加载商品详情...</div>
      ) : goods ? (
        <div className="card">
          <div className="goods-cover" style={{ height: 260, borderRadius: 10, marginBottom: 18 }}>
            {imgSrc ? (
              <img src={imgSrc} alt={goods.name} onError={() => setImgFailed(true)} />
            ) : (
              <span className="goods-cover-fallback">DIO</span>
            )}
          </div>

          <div className="row-between" style={{ marginBottom: 8 }}>
            <span className="badge badge-normal">{goods.group_name}</span>
            <span className="page-subtitle tabular">当前余额：{goods.points_balance} PTS</span>
          </div>

          <h1 className="page-title" style={{ marginBottom: 8 }}>
            {goods.name}
          </h1>
          <p className="page-subtitle" style={{ fontSize: 14, marginBottom: 16 }}>
            {goods.description || '暂无商品详细说明'}
          </p>

          <div className="kv-list" style={{ marginBottom: 20 }}>
            <div className="kv-row">
              <span className="kv-key">兑换所需积分</span>
              <span className="kv-val tabular" style={{ fontSize: 18 }}>
                {goods.price_points} PTS
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-key">剩余库存</span>
              <span className="kv-val tabular">{goods.stock} 件</span>
            </div>
            {goods.purchase_limit_per_user > 0 && (
              <div className="kv-row">
                <span className="kv-key">限购规则</span>
                <span className="kv-val tabular">
                  每 {goods.purchase_limit_hours} 小时限 {goods.purchase_limit_per_user} 件（已兑 {goods.user_exchange_count} 件）
                </span>
              </div>
            )}
            {goods.sale_starts_at && (
              <div className="kv-row">
                <span className="kv-key">开售时间</span>
                <span className="kv-val tabular">{formatDateTime(goods.sale_starts_at)}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            className="btn btn-primary btn-full"
            disabled={!isGoodsBuyable(goods)}
            onClick={() => {
              flow.setExchangeError('')
              flow.setConfirmGoods(goods)
            }}
          >
            {isSalePendingStart(goods)
              ? '尚未开售'
              : goods.sold_out || goods.stock <= 0
                ? '已兑完'
                : goods.limit_reached
                  ? '已达到限购次数'
                  : goods.points_balance < goods.price_points
                    ? '积分不足'
                    : `确认用 ${goods.price_points} 积分兑换`}
          </button>
        </div>
      ) : null}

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
            将消耗 <strong className="tabular">{flow.confirmGoods.price_points} PTS</strong> 兑换{' '}
            <strong>{flow.confirmGoods.name}</strong>，是否继续？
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
