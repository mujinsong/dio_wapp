import type { GoodsDTO } from './types'

export interface PendingExchangeOperation {
  id: string
  actorId: string
  goodsId: number
  goodsName: string
  pricePoints: number
  createdAt: number
}

const STORAGE_PREFIX = 'dio_web_pending_ops_v1_'

const NON_DEFINITIVE_OPERATION_CODES = new Set([
  'idempotency_in_progress',
  'operation_result_archived',
  'missing_token',
  'invalid_token',
  'session_changed',
  'exchange_busy',
  'rate_limited'
])

export function createRequestId(prefix = 'op'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`
  }
  const randomPart = Math.random().toString(36).slice(2, 14)
  return `${prefix}_${Date.now().toString(36)}_${randomPart}`
}

function keyForActor(actorId: string | number): string {
  return `${STORAGE_PREFIX}${String(actorId || 'anonymous')}`
}

function isValidOperation(raw: unknown, actor: string): raw is PendingExchangeOperation {
  if (!raw || typeof raw !== 'object') return false
  const op = raw as Record<string, unknown>
  return (
    typeof op.id === 'string' &&
    op.id.length > 0 &&
    String(op.actorId || '') === actor &&
    typeof op.goodsId === 'number' &&
    Number.isFinite(op.goodsId) &&
    op.goodsId > 0 &&
    typeof op.goodsName === 'string' &&
    typeof op.pricePoints === 'number' &&
    Number.isFinite(op.pricePoints) &&
    typeof op.createdAt === 'number'
  )
}

function readRawList(actor: string): PendingExchangeOperation[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(keyForActor(actor))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(item => isValidOperation(item, actor))
  } catch {
    return []
  }
}

function writeRawList(actor: string, list: PendingExchangeOperation[]): void {
  if (typeof localStorage === 'undefined') return
  try {
    if (list.length === 0) {
      localStorage.removeItem(keyForActor(actor))
    } else {
      localStorage.setItem(keyForActor(actor), JSON.stringify(list))
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function listPendingExchanges(actorId: string | number): PendingExchangeOperation[] {
  return readRawList(String(actorId || 'anonymous'))
}

export function resolveExchangeOperation(
  actorId: string | number,
  goods: Pick<GoodsDTO, 'id' | 'name' | 'price_points'>
): PendingExchangeOperation {
  const actor = String(actorId || 'anonymous')
  const list = readRawList(actor)
  const existing = list.find(item => item.goodsId === goods.id)
  if (existing) {
    const updated: PendingExchangeOperation = {
      ...existing,
      goodsName: goods.name,
      pricePoints: goods.price_points
    }
    const next = list.filter(item => item.id !== updated.id)
    next.push(updated)
    writeRawList(actor, next)
    return updated
  }

  const created: PendingExchangeOperation = {
    id: createRequestId('exchange'),
    actorId: actor,
    goodsId: goods.id,
    goodsName: goods.name,
    pricePoints: goods.price_points,
    createdAt: Date.now()
  }
  writeRawList(actor, [...list, created])
  return created
}

export function clearExchangeOperation(actorId: string | number, operationId: string): void {
  if (!operationId) return
  const actor = String(actorId || 'anonymous')
  const list = readRawList(actor)
  const remaining = list.filter(item => item.id !== operationId)
  writeRawList(actor, remaining)
}

export function shouldDiscardOperationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const statusCode = (err as { statusCode?: unknown }).statusCode
  const code = (err as { code?: unknown }).code
  if (typeof statusCode !== 'number') return false
  return (
    statusCode >= 400 &&
    statusCode < 500 &&
    statusCode !== 401 &&
    statusCode !== 408 &&
    statusCode !== 429 &&
    typeof code === 'string' &&
    !NON_DEFINITIVE_OPERATION_CODES.has(code)
  )
}
