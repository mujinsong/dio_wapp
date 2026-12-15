import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ConfirmModal } from '../components/ConfirmModal'
import { useAuth } from '../context/AuthContext'
import { cancelOrder, createRedeemQRCode, getOrder } from '../lib/api'
import { copyText, formatDateTime, formatRemainingMs, orderStatusLabel } from '../lib/format'
import { createRequestId } from '../lib/operationRequest'
import type { ExchangeOrderDTO, RedeemQRCodeDTO } from '../lib/types'

const MAX_EXPIRY_POLLS = 3

export function OrderDetailPage() {
  const { id } = useParams()
  const orderId = Number(id || 0)
  const { refreshMe } = useAuth()

  const [order, setOrder] = useState<ExchangeOrderDTO | null>(null)
  const [qr, setQr] = useState<RedeemQRCodeDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [qrLoading, setQrLoading] = useState(false)
  const [canceling, setCanceling] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [error, setError] = useState('')
  const [countdownText, setCountdownText] = useState('')
  const [copied, setCopied] = useState(false)

  const qrOrderIdRef = useRef<number>(0)
  const expiryPollsRef = useRef<number>(0)
  const cancelReqIdRef = useRef<string>('')

  const loadOrder = useCallback(async (ensureQR = true) => {
    if (!orderId) {
      setError('订单编号无效')
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const next = await getOrder(orderId)
      setOrder(next)
      if (next.status !== 'pending') {
        setQr(null)
        qrOrderIdRef.current = 0
        return
      }
      if (ensureQR && qrOrderIdRef.current !== next.id) {
        setQrLoading(true)
        try {
          const generated = await createRedeemQRCode(next.id)
          qrOrderIdRef.current = next.id
          setQr(generated)
        } finally {
          setQrLoading(false)
        }
      }
    } catch (err) {
      setError((err as Error).message || '订单加载失败')
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    qrOrderIdRef.current = 0
    expiryPollsRef.current = 0
    cancelReqIdRef.current = ''
    void loadOrder(true)
  }, [loadOrder])

  useEffect(() => {
    if (!order || order.status !== 'pending' || !order.expires_at) {
      setCountdownText('')
      return
    }

    let retryTimeout: number | undefined
    const tick = () => {
      const remaining = new Date(order.expires_at!).getTime() - Date.now()
      if (remaining > 0) {
        setCountdownText(`核销有效期剩余 ${formatRemainingMs(remaining)}`)
        return
      }
      if (expiryPollsRef.current >= MAX_EXPIRY_POLLS) {
        setCountdownText('核销已超期，请点击右上角刷新同步最新状态')
        return
      }
      expiryPollsRef.current += 1
      setCountdownText('核销有效期已到，正在同步订单状态...')
      retryTimeout = window.setTimeout(() => {
        void loadOrder(false)
      }, 2000)
    }

    tick()
    const interval = window.setInterval(tick, 1000)
    return () => {
      window.clearInterval(interval)
      if (retryTimeout) window.clearTimeout(retryTimeout)
    }
  }, [order, loadOrder])

  const handleRefreshQR = async () => {
    if (!order || order.status !== 'pending' || qrLoading) return
    setQrLoading(true)
    setError('')
    try {
      const generated = await createRedeemQRCode(order.id)
      qrOrderIdRef.current = order.id
      setQr(generated)
    } catch (err) {
      setError((err as Error).message || '核销二维码刷新失败')
    } finally {
      setQrLoading(false)
    }
  }

  const handleCancelOrder = async () => {
    if (!order || canceling) return
    if (!cancelReqIdRef.current) {
      cancelReqIdRef.current = createRequestId('cancel')
    }
    setCanceling(true)
    setError('')
    try {
      const result = await cancelOrder(order.id, cancelReqIdRef.current)
      cancelReqIdRef.current = ''
      setOrder(result.order)
      setQr(null)
      setCancelOpen(false)
      await refreshMe()
    } catch (err) {
      setError((err as Error).message || '取消订单失败')
      setCancelOpen(false)
    } finally {
      setCanceling(false)
    }
  }

  const handleCopyNo = async () => {
    if (!order?.order_no) return
    const ok = await copyText(order.order_no)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    }
  }

  return (
    <div>
      <div className="page-header">
        <Link to="/orders" className="btn btn-secondary btn-sm">
          ← 返回订单列表
        </Link>
        <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => void loadOrder(true)}>
          刷新订单
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading && !order ? (
        <div className="card empty-state">正在加载订单详情...</div>
      ) : order ? (
        <div className="list-stack">
          {order.status === 'pending' && (
            <div className="card qr-card">
              <h2 className="page-title" style={{ fontSize: 18 }}>
                现场核销二维码
              </h2>
              <p className="page-subtitle">请在现场向工作人员出示此二维码完成核销</p>
              <div className="qr-frame">
                {qrLoading && <span className="page-subtitle">正在生成核销码...</span>}
                {!qrLoading && qr && <img src={qr.qr_image} alt="订单核销二维码" />}
              </div>
              {countdownText && (
                <div className="page-subtitle tabular" style={{ marginBottom: 12 }}>
                  {countdownText}
                </div>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={qrLoading}
                onClick={() => void handleRefreshQR()}
              >
                {qrLoading ? '刷新中...' : '更换核销二维码'}
              </button>
            </div>
          )}

          <div className="card">
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h1 className="page-title" style={{ fontSize: 20 }}>
                {order.goods_name}
              </h1>
              <span className={`badge badge-${order.status}`}>{orderStatusLabel(order.status)}</span>
            </div>

            <div className="kv-list">
              <div className="kv-row">
                <span className="kv-key">订单编号</span>
                <span className="kv-val tabular">
                  {order.order_no}{' '}
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleCopyNo()}>
                    {copied ? '已复制' : '复制'}
                  </button>
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">所属团体</span>
                <span className="kv-val">{order.group_name}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">消耗积分</span>
                <span className="kv-val tabular">{order.points_cost} PTS</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">下单时间</span>
                <span className="kv-val tabular">{formatDateTime(order.created_at)}</span>
              </div>
              {order.expires_at && order.status === 'pending' && (
                <div className="kv-row">
                  <span className="kv-key">核销截止</span>
                  <span className="kv-val tabular">{formatDateTime(order.expires_at)}</span>
                </div>
              )}
              {order.redeemed_at && (
                <div className="kv-row">
                  <span className="kv-key">核销时间</span>
                  <span className="kv-val tabular">{formatDateTime(order.redeemed_at)}</span>
                </div>
              )}
              {order.canceled_at && (
                <div className="kv-row">
                  <span className="kv-key">取消时间</span>
                  <span className="kv-val tabular">{formatDateTime(order.canceled_at)}</span>
                </div>
              )}
              {order.expired_at && (
                <div className="kv-row">
                  <span className="kv-key">过期退款时间</span>
                  <span className="kv-val tabular">{formatDateTime(order.expired_at)}</span>
                </div>
              )}
            </div>

            {order.status === 'pending' && (
              <div style={{ marginTop: 18 }}>
                <button
                  type="button"
                  className="btn btn-danger btn-full"
                  disabled={canceling}
                  onClick={() => setCancelOpen(true)}
                >
                  取消订单并退回积分
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}

      <ConfirmModal
        open={cancelOpen}
        title="确认取消订单"
        confirmText="确认取消"
        cancelText="再想想"
        danger
        loading={canceling}
        onCancel={() => setCancelOpen(false)}
        onConfirm={() => void handleCancelOrder()}
      >
        取消订单后，将立即退回 <strong className="tabular">{order?.points_cost || 0} PTS</strong> 并恢复商品库存，确定继续？
      </ConfirmModal>
    </div>
  )
}
