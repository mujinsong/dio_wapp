import { beforeEach, describe, expect, it } from 'vitest'
import { ApiError, translateErrorPayload } from '../src/lib/errors'
import {
  formatRemainingMs,
  isGoodsBuyable,
  ledgerTitle,
  orderStatusLabel,
  safeImageUrl,
  validatePasswordInput,
  validateUsernameInput
} from '../src/lib/format'
import {
  clearExchangeOperation,
  listPendingExchanges,
  resolveExchangeOperation,
  shouldDiscardOperationError
} from '../src/lib/operationRequest'
import type { GoodsDTO } from '../src/lib/types'

function sampleGoods(overrides: Partial<GoodsDTO> = {}): GoodsDTO {
  return {
    id: 11,
    agency_id: 1,
    agency_name: '默认事务所',
    group_id: 2,
    group_name: '星光团',
    name: '限定特典券',
    description: '现场兑换券',
    image_url: 'https://cdn.example.com/item.png',
    price_points: 100,
    stock: 5,
    purchase_limit_per_user: 0,
    purchase_limit_hours: 0,
    purchase_limit_started_at: null,
    sale_starts_at: null,
    purchase_limit_ends_at: null,
    purchase_limit_active: false,
    user_exchange_count: 0,
    limit_reached: false,
    status: 'on_sale',
    sort: 10,
    sold_out: false,
    points_balance: 200,
    updated_at: '2026-12-15T00:00:00Z',
    ...overrides
  }
}

describe('errors translation', () => {
  it('translates known backend auth and shop errors to Chinese', () => {
    const credErr = translateErrorPayload({ code: 'invalid_credentials' }, 401)
    expect(credErr).toBeInstanceOf(ApiError)
    expect(credErr.message).toBe('用户名或密码错误')
    expect(credErr.statusCode).toBe(401)

    const qrErr = translateErrorPayload({ code: 'web_login_expired' }, 410)
    expect(qrErr.message).toContain('已过期')

    const internalErr = translateErrorPayload({ code: 'internal_error', request_id: 'req-99' }, 500)
    expect(internalErr.message).toContain('req-99')
  })
})

describe('operationRequest idempotency and isolation', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('reuses request ID for the same actor and goods and isolates across actors', () => {
    const goods = sampleGoods()
    const first = resolveExchangeOperation(101, goods)
    const second = resolveExchangeOperation(101, goods)
    expect(second.id).toBe(first.id)

    const otherActor = resolveExchangeOperation(202, goods)
    expect(otherActor.id).not.toBe(first.id)
    expect(listPendingExchanges(101)).toHaveLength(1)
    expect(listPendingExchanges(202)).toHaveLength(1)

    clearExchangeOperation(101, first.id)
    expect(listPendingExchanges(101)).toHaveLength(0)
    expect(listPendingExchanges(202)).toHaveLength(1)
  })

  it('discards definitive 4xx errors and keeps retryable or ambiguous errors', () => {
    expect(shouldDiscardOperationError(new ApiError('goods_sold_out', 'sold out', 409))).toBe(true)
    expect(shouldDiscardOperationError(new ApiError('goods_price_changed', 'price changed', 409))).toBe(true)
    expect(shouldDiscardOperationError(new ApiError('insufficient_points', 'low balance', 400))).toBe(true)

    expect(shouldDiscardOperationError(new ApiError('exchange_busy', 'busy', 409))).toBe(false)
    expect(shouldDiscardOperationError(new ApiError('rate_limited', 'limit', 429))).toBe(false)
    expect(shouldDiscardOperationError(new ApiError('operation_result_archived', 'archived', 409))).toBe(false)
    expect(shouldDiscardOperationError(new ApiError('missing_token', 'auth', 401))).toBe(false)
    expect(shouldDiscardOperationError(new ApiError('internal_error', '500', 500))).toBe(false)
    expect(shouldDiscardOperationError(new ApiError('network_error', 'net', 0))).toBe(false)
  })
})

describe('format, image safety, and validators', () => {
  it('validates HTTP/HTTPS image URLs and blocks unsafe schemes', () => {
    expect(safeImageUrl('https://cdn.example.com/a.jpg')).toBe('https://cdn.example.com/a.jpg')
    expect(safeImageUrl('http://localhost:8080/a.jpg')).toBe('http://localhost:8080/a.jpg')
    expect(safeImageUrl('javascript:alert(1)')).toBe('')
    expect(safeImageUrl('data:text/html,<script>')).toBe('')
    expect(safeImageUrl('')).toBe('')
  })

  it('validates usernames, passwords, buyability, and labels', () => {
    expect(validateUsernameInput('Fan_01')).toBe('')
    expect(validateUsernameInput('_bad')).not.toBe('')
    expect(validateUsernameInput('ab')).not.toBe('')

    expect(validatePasswordInput('Passw0rd1')).toBe('')
    expect(validatePasswordInput('short1')).not.toBe('')
    expect(validatePasswordInput('onlyletters')).not.toBe('')

    expect(isGoodsBuyable(sampleGoods())).toBe(true)
    expect(isGoodsBuyable(sampleGoods({ points_balance: 50 }))).toBe(false)
    expect(isGoodsBuyable(sampleGoods({ stock: 0 }))).toBe(false)

    expect(orderStatusLabel('pending')).toBe('待核销')
    expect(ledgerTitle({ type: 'order_refund', remark: '订单超时自动退款' })).toBe('订单超时退款')
    expect(formatRemainingMs(95000)).toBe('01:35')
  })
})
