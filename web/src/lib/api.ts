import { ApiError, translateErrorPayload } from './errors'
import type {
  CancelOrderResult,
  ExchangeOrderDTO,
  ExchangeOrderPage,
  ExchangeRecovery,
  ExchangeResult,
  GoodsDTO,
  IdentityQRCodeDTO,
  LoginResult,
  PointLedgerPage,
  RedeemQRCodeDTO,
  ShopGroupDTO,
  UserDTO,
  WebLoginPollResult,
  WebLoginQRCodeDTO
} from './types'

const TOKEN_KEY = 'dio_web_token'
const USER_KEY = 'dio_web_user'
const API_BASE = (import.meta.env.VITE_API_BASE || '/dio_wapp/api/v1').replace(/\/$/, '')

let sessionEpoch = 0
let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler
}

export function getSessionEpoch(): number {
  return sessionEpoch
}

export function getStoredToken(): string {
  if (typeof localStorage === 'undefined') return ''
  try {
    return localStorage.getItem(TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

export function getStoredUser(): UserDTO | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(USER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed.id === 'number' ? (parsed as UserDTO) : null
  } catch {
    return null
  }
}

export function saveSession(token: string, user: UserDTO): void {
  sessionEpoch++
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(TOKEN_KEY, token)
    localStorage.setItem(USER_KEY, JSON.stringify(user))
  } catch {
    // Ignore storage errors
  }
}

export function updateStoredUser(user: UserDTO): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(user))
  } catch {
    // Ignore storage errors
  }
}

export function clearSession(): void {
  sessionEpoch++
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
  } catch {
    // Ignore storage errors
  }
}

export function isSessionExpiredError(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false
  return err.code === 'missing_token' || err.code === 'invalid_token' || err.code === 'user_disabled'
}

export async function apiRequest<T>(
  method: string,
  path: string,
  body?: unknown,
  options: { auth?: boolean; signal?: AbortSignal } = {}
): Promise<T> {
  const requiresAuth = options.auth !== false
  const capturedEpoch = sessionEpoch
  const token = requiresAuth ? getStoredToken() : ''
  if (requiresAuth && !token) {
    throw new ApiError('missing_token', '请先登录账号', 401)
  }

  const headers: Record<string, string> = {}
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (requiresAuth && token) {
    headers.Authorization = `Bearer ${token}`
  }

  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: options.signal
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('aborted', '请求已取消', 0)
    }
    throw new ApiError('network_error', '网络连接失败，请检查网络或服务状态后重试', 0)
  }

  if (requiresAuth && capturedEpoch !== sessionEpoch) {
    throw new ApiError('session_changed', '登录状态已切换，请重新操作', 401)
  }

  let json: Record<string, unknown> | null = null
  try {
    json = (await res.json()) as Record<string, unknown>
  } catch {
    json = null
  }

  if (res.ok) {
    return (json || {}) as T
  }

  const errPayload = json && typeof json.error === 'object' ? (json.error as { code?: string; message?: string; request_id?: string }) : null
  const apiErr = translateErrorPayload(errPayload, res.status)
  if (requiresAuth && isSessionExpiredError(apiErr) && unauthorizedHandler) {
    unauthorizedHandler()
  }
  throw apiErr
}

export function registerAccount(input: { username: string; password: string; nickname: string }): Promise<LoginResult> {
  return apiRequest<LoginResult>('POST', '/auth/register', input, { auth: false })
}

export function loginWithPassword(input: { username: string; password: string }): Promise<LoginResult> {
  return apiRequest<LoginResult>('POST', '/auth/password-login', input, { auth: false })
}

export async function createWebLoginQRCode(): Promise<WebLoginQRCodeDTO> {
  const res = await apiRequest<{ web_login: WebLoginQRCodeDTO }>('POST', '/auth/web-login/qrcode', {}, { auth: false })
  return res.web_login
}

export async function pollWebLogin(ticket: string, signal?: AbortSignal): Promise<WebLoginPollResult> {
  const res = await apiRequest<{ poll: WebLoginPollResult }>('POST', '/auth/web-login/poll', { ticket }, { auth: false, signal })
  return res.poll
}

export async function fetchMe(signal?: AbortSignal): Promise<UserDTO> {
  const res = await apiRequest<{ user: UserDTO }>('GET', '/auth/me', undefined, { signal })
  return res.user
}

export async function updateProfile(nickname: string): Promise<UserDTO> {
  const res = await apiRequest<{ user: UserDTO }>('PUT', '/auth/profile', { nickname })
  return res.user
}

export async function setOrChangePassword(input: {
  username?: string
  current_password?: string
  new_password: string
}): Promise<UserDTO> {
  const res = await apiRequest<{ user: UserDTO }>('POST', '/auth/password', input)
  return res.user
}

export async function createIdentityQRCode(): Promise<IdentityQRCodeDTO> {
  const res = await apiRequest<{ identity_qr: IdentityQRCodeDTO }>('POST', '/users/me/identity-qrcode', {})
  return res.identity_qr
}

export async function listMyLedgers(cursor = 0, limit = 20): Promise<PointLedgerPage> {
  const res = await apiRequest<{ page: PointLedgerPage }>('GET', `/users/me/point-ledgers?cursor=${cursor}&limit=${limit}`)
  return res.page
}

export async function listShopGroups(): Promise<ShopGroupDTO[]> {
  const res = await apiRequest<{ groups: ShopGroupDTO[] }>('GET', '/shop/groups')
  return Array.isArray(res.groups) ? res.groups : []
}

export async function listGoods(groupId = 0): Promise<GoodsDTO[]> {
  const query = groupId > 0 ? `?group_id=${groupId}` : ''
  const res = await apiRequest<{ goods: GoodsDTO[] }>('GET', `/goods${query}`)
  return Array.isArray(res.goods) ? res.goods : []
}

export async function getGoods(goodsId: number): Promise<GoodsDTO> {
  const res = await apiRequest<{ goods: GoodsDTO }>('GET', `/goods/${goodsId}`)
  return res.goods
}

export async function exchangeGoods(input: {
  goods_id: number
  request_id: string
  expected_price_points: number
}): Promise<ExchangeResult> {
  const res = await apiRequest<{ result: ExchangeResult }>('POST', '/exchange/orders', input)
  return res.result
}

export async function recoverExchange(goodsId: number, requestId: string): Promise<ExchangeRecovery> {
  const res = await apiRequest<{ recovery: ExchangeRecovery }>(
    'GET',
    `/exchange/requests/${encodeURIComponent(requestId)}?goods_id=${goodsId}`
  )
  return res.recovery
}

export async function listOrders(status = 'all', cursor = 0, limit = 20): Promise<ExchangeOrderPage> {
  const res = await apiRequest<{ page: ExchangeOrderPage }>(
    'GET',
    `/exchange/orders?status=${encodeURIComponent(status)}&cursor=${cursor}&limit=${limit}`
  )
  return res.page
}

export async function getOrder(orderId: number): Promise<ExchangeOrderDTO> {
  const res = await apiRequest<{ order: ExchangeOrderDTO }>('GET', `/exchange/orders/${orderId}`)
  return res.order
}

export async function cancelOrder(orderId: number, requestId: string): Promise<CancelOrderResult> {
  const res = await apiRequest<{ result: CancelOrderResult }>('POST', `/exchange/orders/${orderId}/cancel`, {
    request_id: requestId
  })
  return res.result
}

export async function createRedeemQRCode(orderId: number): Promise<RedeemQRCodeDTO> {
  const res = await apiRequest<{ redeem_qr: RedeemQRCodeDTO }>('POST', `/exchange/orders/${orderId}/redeem-qrcode`, {})
  return res.redeem_qr
}
