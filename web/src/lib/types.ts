export interface AgencyPointDTO {
  agency_id: number
  agency_name: string
  balance: number
}

export interface StaffGroupDTO {
  agency_id: number
  agency_name: string
  group_id: number
  group_name: string
  display_name: string
  member_role: string
}

export interface AdminAgencyDTO {
  agency_id: number
  agency_name: string
  display_name: string
}

export interface UserDTO {
  id: number
  openid: string
  username?: string
  has_password: boolean
  has_wechat: boolean
  nickname: string
  avatar: string
  status: string
  points_balance: number
  point_accounts: AgencyPointDTO[]
  roles: string[]
  staff_groups?: StaffGroupDTO[]
  admin_agencies?: AdminAgencyDTO[]
}

export interface LoginResult {
  token: string
  expires_in: number
  user: UserDTO
}

export interface WebLoginQRCodeDTO {
  ticket: string
  payload: string
  qr_image: string
  expires_at: string
}

export interface WebLoginPollResult {
  status: 'pending' | 'confirmed' | 'expired'
  expires_at: string
  token?: string
  expires_in?: number
  user?: UserDTO
}

export interface IdentityQRCodeDTO {
  token: string
  payload: string
  qr_image: string
  expires_at: string
}

export interface PointLedgerDTO {
  id: number
  agency_id: number
  agency_name: string
  group_id: number
  group_name: string
  before_points: number
  delta_points: number
  after_points: number
  type: string
  remark: string
  created_at: string
}

export interface PointLedgerPage {
  items: PointLedgerDTO[]
  next_cursor: number
  has_more: boolean
}

export interface ShopGroupDTO {
  id: number
  agency_id: number
  agency_name: string
  name: string
  description: string
  sort: number
}

export interface GoodsDTO {
  id: number
  agency_id: number
  agency_name: string
  group_id: number
  group_name: string
  name: string
  description: string
  image_url: string
  price_points: number
  stock: number
  purchase_limit_per_user: number
  purchase_limit_hours: number
  purchase_limit_started_at: string | null
  sale_starts_at: string | null
  purchase_limit_ends_at: string | null
  purchase_limit_active: boolean
  user_exchange_count: number
  limit_reached: boolean
  status: string
  sort: number
  sold_out: boolean
  points_balance: number
  updated_at: string
}

export interface ExchangeOrderDTO {
  id: number
  order_no: string
  agency_id: number
  agency_name: string
  group_id: number
  group_name: string
  goods_id: number
  goods_name: string
  points_cost: number
  status: 'pending' | 'redeemed' | 'canceled' | 'expired' | string
  redeemed_by: number
  redeemed_at: string | null
  canceled_at: string | null
  expires_at: string | null
  expired_at: string | null
  created_at: string
}

export interface ExchangeOrderPage {
  items: ExchangeOrderDTO[]
  next_cursor: number
  has_more: boolean
  pending_count: number
}

export interface ExchangeResult {
  agency_id: number
  order: ExchangeOrderDTO
  before_points: number
  after_points: number
  remaining_stock: number
  user_exchange_count: number
}

export interface ExchangeRecovery {
  completed: boolean
  request_id: string
  goods_id: number
  order?: ExchangeOrderDTO | null
}

export interface RedeemQRCodeDTO {
  token: string
  payload: string
  qr_image: string
  order_id: number
  order_no: string
  goods_name: string
  created_at: string
}

export interface CancelOrderResult {
  order: ExchangeOrderDTO
  before_points: number
  after_points: number
  restored_stock: number
  refund_ledger_id: number
}
