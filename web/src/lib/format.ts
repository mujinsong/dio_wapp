import type { GoodsDTO, PointLedgerDTO, UserDTO } from './types'

export function greetingByHour(date = new Date()): string {
  const hour = date.getHours()
  if (hour < 6) return '凌晨好'
  if (hour < 12) return '上午好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

export function displayNameForUser(user: UserDTO | null | undefined): string {
  if (!user) return '未登录'
  if (user.nickname && user.nickname.trim()) return user.nickname.trim()
  if (user.username && user.username.trim()) return user.username.trim()
  return user.has_wechat ? '微信用户' : `会员 #${user.id}`
}

export function formatDateTime(raw: string | null | undefined): string {
  if (!raw) return '-'
  const date = new Date(raw)
  if (!Number.isFinite(date.getTime())) return '-'
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatRemainingMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '00:00'
  const totalSeconds = Math.ceil(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  if (hours > 0) {
    return `${hours}小时 ${pad(minutes)}分 ${pad(seconds)}秒`
  }
  return `${pad(minutes)}:${pad(seconds)}`
}

export function safeImageUrl(raw: string | null | undefined): string {
  const trimmed = (raw || '').trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString()
    }
    return ''
  } catch {
    return ''
  }
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: '待核销',
  redeemed: '已核销',
  canceled: '已取消',
  expired: '已过期'
}

export function orderStatusLabel(status: string): string {
  return ORDER_STATUS_LABELS[status] || status || '-'
}

const LEDGER_TYPE_NAMES: Record<string, string> = {
  staff_add: '现场积分入账',
  exchange_cost: '兑换商品',
  order_refund: '订单取消退款',
  admin_adjust: '管理员积分纠错',
  grant_reversal: '积分冲正'
}

export function ledgerTitle(item: Pick<PointLedgerDTO, 'type' | 'remark'>): string {
  if (item.type === 'order_refund' && String(item.remark || '').includes('超时')) {
    return '订单超时退款'
  }
  return LEDGER_TYPE_NAMES[item.type] || '积分变动'
}

export function isSalePendingStart(goods: Pick<GoodsDTO, 'sale_starts_at'>, nowMs = Date.now()): boolean {
  if (!goods.sale_starts_at) return false
  const startMs = new Date(goods.sale_starts_at).getTime()
  return Number.isFinite(startMs) && startMs > nowMs
}

export function isGoodsBuyable(goods: GoodsDTO, nowMs = Date.now()): boolean {
  return (
    goods.status === 'on_sale' &&
    !goods.sold_out &&
    goods.stock > 0 &&
    !goods.limit_reached &&
    !isSalePendingStart(goods, nowMs) &&
    goods.points_balance >= goods.price_points
  )
}

const USERNAME_RE = /^[a-z0-9][a-z0-9_.-]{2,31}$/

export function validateUsernameInput(raw: string): string {
  const normalized = raw.trim().toLowerCase()
  if (!USERNAME_RE.test(normalized)) {
    return '用户名需为 3 至 32 位小写字母、数字或 _.-，且以字母或数字开头'
  }
  return ''
}

export function validatePasswordInput(password: string): string {
  if (password.length < 8 || password.length > 72) {
    return '密码长度需在 8 至 72 位之间'
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return '密码需同时包含字母和数字'
  }
  return ''
}

export async function copyText(text: string): Promise<boolean> {
  if (!text) return false
  if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.setAttribute('readonly', '')
      textarea.style.position = 'fixed'
      textarea.style.left = '-9999px'
      document.body.appendChild(textarea)
      textarea.select()
      const copied = document.execCommand('copy')
      document.body.removeChild(textarea)
      return copied
    } catch {
      return false
    }
  }
  return false
}
