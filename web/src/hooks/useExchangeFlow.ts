import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { exchangeGoods, getSessionEpoch, recoverExchange } from '../lib/api'
import { orderStatusLabel } from '../lib/format'
import {
  clearExchangeOperation,
  listPendingExchanges,
  resolveExchangeOperation,
  shouldDiscardOperationError,
  type PendingExchangeOperation
} from '../lib/operationRequest'
import type { ExchangeRecovery, GoodsDTO } from '../lib/types'

export function useExchangeFlow(onReloadData?: () => Promise<void> | void) {
  const { user, refreshMe } = useAuth()
  const navigate = useNavigate()
  const actorId = user?.id || 0

  const [pendingOps, setPendingOps] = useState<PendingExchangeOperation[]>(() =>
    actorId ? listPendingExchanges(actorId) : []
  )
  const [confirmGoods, setConfirmGoods] = useState<GoodsDTO | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [exchangeError, setExchangeError] = useState('')
  const [toast, setToast] = useState('')
  const [recoveryState, setRecoveryState] = useState<{
    op: PendingExchangeOperation
    recovery: ExchangeRecovery | null
    loading: boolean
    error: string
  } | null>(null)

  const syncPendingOps = useCallback(() => {
    setPendingOps(actorId ? listPendingExchanges(actorId) : [])
  }, [actorId])

  useEffect(() => {
    syncPendingOps()
  }, [syncPendingOps])

  const showToast = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => {
      setToast(current => (current === message ? '' : current))
    }, 3000)
  }, [])

  const submitExchange = useCallback(async () => {
    if (!confirmGoods || !actorId || submitting) return
    const target = confirmGoods
    const op = resolveExchangeOperation(actorId, target)
    syncPendingOps()
    const epoch = getSessionEpoch()
    setSubmitting(true)
    setExchangeError('')
    try {
      const result = await exchangeGoods({
        goods_id: target.id,
        request_id: op.id,
        expected_price_points: target.price_points
      })
      if (epoch !== getSessionEpoch()) return
      clearExchangeOperation(actorId, op.id)
      syncPendingOps()
      setConfirmGoods(null)
      await Promise.allSettled([refreshMe(), Promise.resolve(onReloadData?.())])
      navigate(`/orders/${result.order.id}`)
    } catch (err) {
      if (epoch !== getSessionEpoch()) return
      const errObj = err as { code?: string; message?: string; statusCode?: number }
      if (shouldDiscardOperationError(err)) {
        clearExchangeOperation(actorId, op.id)
        syncPendingOps()
        if (errObj.code === 'goods_price_changed') {
          setConfirmGoods(null)
          await Promise.resolve(onReloadData?.())
        }
      } else {
        syncPendingOps()
      }
      setExchangeError(errObj.message || '兑换失败，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }, [confirmGoods, actorId, submitting, syncPendingOps, refreshMe, onReloadData, navigate])

  const inspectPendingOp = useCallback(
    async (op: PendingExchangeOperation) => {
      const epoch = getSessionEpoch()
      setRecoveryState({ op, recovery: null, loading: true, error: '' })
      try {
        const rec = await recoverExchange(op.goodsId, op.id)
        if (epoch !== getSessionEpoch()) return
        setRecoveryState({ op, recovery: rec, loading: false, error: '' })
      } catch (err) {
        if (epoch !== getSessionEpoch()) return
        const errObj = err as { code?: string; message?: string }
        setRecoveryState({
          op,
          recovery: null,
          loading: false,
          error: errObj.message || '核对失败，原请求仍保留'
        })
      }
    },
    []
  )

  const dismissRecoveredOp = useCallback(() => {
    if (!recoveryState || !actorId) return
    clearExchangeOperation(actorId, recoveryState.op.id)
    syncPendingOps()
    setRecoveryState(null)
    showToast('已确认核对并清理旧请求')
  }, [recoveryState, actorId, syncPendingOps, showToast])

  const recoverySummaryText = recoveryState?.recovery
    ? recoveryState.recovery.order
      ? `原订单 ${recoveryState.recovery.order.order_no}（${recoveryState.recovery.order.goods_name} · ${recoveryState.recovery.order.points_cost} 积分 · ${orderStatusLabel(recoveryState.recovery.order.status)}）`
      : '历史响应已归档，请到「我的兑换」列表核对后再确认解除。'
    : ''

  return {
    pendingOps,
    confirmGoods,
    setConfirmGoods,
    submitting,
    exchangeError,
    setExchangeError,
    toast,
    recoveryState,
    setRecoveryState,
    recoverySummaryText,
    submitExchange,
    inspectPendingOp,
    dismissRecoveredOp
  }
}
