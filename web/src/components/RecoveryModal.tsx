import { useNavigate } from 'react-router-dom'
import type { ExchangeRecovery } from '../lib/types'
import type { PendingExchangeOperation } from '../lib/operationRequest'

interface RecoveryState {
  op: PendingExchangeOperation
  recovery: ExchangeRecovery | null
  loading: boolean
  error: string
}

interface RecoveryModalProps {
  state: RecoveryState | null
  summaryText: string
  onClose: () => void
  onDismiss: () => void
}

export function RecoveryModal({ state, summaryText, onClose, onDismiss }: RecoveryModalProps) {
  const navigate = useNavigate()
  if (!state) return null

  const order = state.recovery?.order || null

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-panel">
        <h3 className="modal-title">
          {state.loading ? '正在核对兑换结果' : state.error ? '核对结果说明' : '该笔兑换已处理'}
        </h3>
        <div className="modal-body">
          {state.loading && '正在向服务器查询原请求处理状态，请稍候...'}
          {!state.loading && state.error && state.error}
          {!state.loading && state.recovery && summaryText}
        </div>
        <div className="modal-actions" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" disabled={state.loading} onClick={onClose}>
            关闭
          </button>
          {order && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={state.loading}
              onClick={() => {
                onClose()
                navigate(`/orders/${order.id}`)
              }}
            >
              查看原订单
            </button>
          )}
          {state.recovery && (
            <button
              type="button"
              className="btn btn-danger"
              disabled={state.loading}
              onClick={onDismiss}
            >
              确认已核对，清理旧请求
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
