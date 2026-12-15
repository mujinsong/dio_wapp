const config = require('./config')
const session = require('./session')

const ERROR_MESSAGES = {
  internal_error: '服务暂时异常，请稍后重试',
  database_unavailable: '数据库服务暂不可用，请稍后重试',
  redis_unavailable: '缓存服务暂不可用，请稍后重试',
  wechat_login_failed: '微信登录失败，请稍后重试',
  wechat_request_failed: '微信接口请求失败，请稍后重试',
  wechat_response_error: '微信登录校验失败，请重试',
  wechat_not_configured: '服务端暂未配置微信登录',
  invalid_code: '微信登录凭证无效，请重试',
  rate_limited: '操作过于频繁，请稍后再试',
  idempotency_conflict: '请求编号冲突，请刷新页面后重试',
  idempotency_in_progress: '请求正在处理中，请稍候查看结果',
  invalid_request: '请求参数有误，请检查后重试',
  invalid_pagination: '分页参数无效，请刷新页面重试',
  invalid_request_id: '请求编号无效，请重试',
  missing_token: '登录已失效，请重新登录',
  invalid_token: '登录已失效，请重新登录',
  user_not_found: '未找到对应用户',
  user_disabled: '账户已停用',
  points_balance_limit: '积分余额将超过系统上限',
  goods_price_changed: '商品积分价格已变化，请刷新后重新确认',
  invalid_expected_price: '请刷新商品页面后重新确认兑换价格',
  goods_sold_out: '商品库存不足，已被抢光',
  insufficient_points: '当前可用积分不足',
  goods_off_sale: '商品已下架',
  goods_not_started: '商品尚未到达开售时间',
  goods_not_found: '商品不存在或已删除',
  goods_group_unavailable: '该商品所属团体暂不可用',
  purchase_limit_reached: '已达到该商品的限购次数',
  exchange_busy: '当前兑换人数较多，请稍后重试',
  operation_result_archived: '这笔操作已经处理，详细响应已归档。请先核对订单或积分记录，勿重复提交',
  exchange_request_not_found: '未找到已完成的兑换，旧请求已保留。请稍后重试原兑换，勿另建重复请求',
  order_not_found: '未找到该兑换订单',
  order_not_pending: '当前订单状态不可执行此操作',
  order_already_redeemed: '该订单已核销，无需重复操作',
  order_expired: '该订单已超期失效，积分与库存将自动退回',
  staff_group_forbidden: '您没有该团体的工作人员权限',
  invalid_redeem_token: '核销二维码格式无效',
  redeem_token_not_found: '核销二维码无效或已刷新',
  invalid_qr_token: '身份二维码格式无效',
  qr_token_not_found: '身份二维码无效或已使用，请让用户刷新',
  qr_token_expired: '身份二维码已过期，请让用户刷新',
  cannot_add_self: '不能给自己增加积分',
  staff_daily_points_limit: '已超过今日工作人员积分发放上限',
  staff_daily_usage_inconsistent: '工作人员日额度状态异常，请联系管理员',
  group_name_exists: '同事务所下已存在同名团体',
  group_not_found: '未找到对应团体或团体已停用',
  group_unavailable: '目标团体当前不可用',
  invalid_group: '请选择有效的团体',
  invalid_agency: '请选择有效的事务所',
  invalid_image_url: '图片地址必须是有效的 HTTP 或 HTTPS 链接',
  invalid_goods_text: '商品描述或图片链接格式有误或超出长度限制',
  invalid_name: '商品名称不能为空且不能超过 128 个字',
  invalid_price: '商品积分价格必须在允许范围内',
  invalid_stock: '商品库存数量无效',
  invalid_purchase_limit: '限购次数或限购时长设置无效',
  invalid_purchase_limit_window: '限购次数与限购小时数需同时设置或同时为 0',
  invalid_status: '状态参数无效',
  missing_goods_version: '商品数据版本缺失，请刷新后重试',
  goods_snapshot_changed: '商品已被他人修改，请刷新后重新编辑',
  goods_request_pending: '该商品已有待审核的变更申请，请先处理原申请',
  goods_changed: '商品信息已发生变化，原申请无法直接生效',
  goods_request_reviewed: '该商品申请已被审核完成',
  goods_request_not_found: '未找到对应的商品变更申请',
  reviewer_cannot_review_self: '不能审核自己提交的申请',
  cannot_review_own_request: '不能审核本人提交或本人受益的积分申请',
  submitter_permission_changed: '提交人已失去该团体权限，无法通过此申请',
  grant_submitter_inactive: '提交该积分申请的工作人员已无权限',
  grant_request_already_reviewed: '该积分申请已被审核完成',
  grant_request_not_found: '未找到对应的积分发放记录',
  point_grant_review_forbidden: '您没有审核该团体积分申请的权限',
  admin_agency_forbidden: '您没有该事务所的管理员权限',
  admin_forbidden: '您没有管理员操作权限',
  team_leader_group_forbidden: '您没有该团体的负责人权限',
  staff_goods_forbidden: '您没有该团体的商品管理权限',
  goods_review_forbidden: '您没有审核该商品申请的权限',
  staff_member_not_found: '未找到该工作人员记录',
  last_team_leader: '每个启用中的团体至少需要保留一位团队负责人',
  invalid_display_name: '工作人员展示名称格式无效或超过长度限制',
  invalid_remark: '备注内容无效或超过长度限制',
  invalid_review_remark: '驳回备注至少需要填写 2 个字',
  correction_grant_forbidden: '只能冲正自己提交的已通过积分记录',
  correction_not_found: '未找到对应的积分冲正申请',
  correction_already_reviewed: '该积分冲正申请已被审核完成',
  correction_source_changed: '原始积分记录状态异常，无法冲正',
  correction_user_disabled: '目标用户已停用，无法执行冲正',
  correction_insufficient_points: '目标用户当前积分余额不足，无法冲正',
  exchange_result_incomplete: '兑换结果尚未同步完成，请到兑换记录核对',
  export_too_large: '导出数据超过 5000 条，请缩短日期范围后重试',
  goods_stock_limit: '商品库存将超过系统上限，请联系工作人员处理',
  grant_not_correctable: '只有已入账的积分记录可以申请冲正',
  correction_already_exists: '该积分记录已有待处理或已批准的冲正申请',
  staff_member_changed: '成员资料已被其他管理员修改，请刷新后重试',
  missing_staff_version: '成员版本信息缺失，请刷新后重试',
  order_not_cancelable: '当前订单状态无法取消',
  order_goods_missing: '订单对应商品已不存在，请联系工作人员处理',
  order_goods_mismatch: '订单商品信息异常，请联系工作人员处理',
  order_refund_inconsistent: '订单退款状态异常，请联系工作人员核对',
  points_too_large: '单次积分数量超出系统上限',
  invalid_points: '积分数值不正确',
  invalid_date: '日期格式或范围无效',
  invalid_date_range: '日期范围无效：需为 1 至 90 天且不晚于今天',
  invalid_keyword: '搜索关键词格式有误或过长',
  invalid_reason: '请填写 2 至 512 字的原因说明',
  invalid_goods: '商品参数无效',
  invalid_order: '订单参数无效',
  invalid_user: '会员参数无效',
  invalid_action: '操作类型无效',
  invalid_approval_status: '审批状态筛选参数无效',
  invalid_correction: '冲正申请参数无效',
  invalid_export_type: '导出类型无效',
  invalid_goods_request: '商品申请参数无效',
  invalid_grant_mode: '积分发放方式无效',
  invalid_grant_request: '积分申请参数无效',
  invalid_group_description: '团体说明不能超过 512 字',
  invalid_group_name: '团体名称需为 1 至 128 字',
  invalid_group_status: '团体状态无效',
  invalid_member_status: '成员状态无效',
  invalid_order_points: '订单积分数值异常',
  invalid_order_status: '订单状态筛选参数无效',
  invalid_payment_method: '请选择正确的收款方式',
  invalid_reconciliation: '账目核对参数无效',
  invalid_staff_member: '工作人员参数无效',
  invalid_staff_role: '成员角色参数无效',
  invalid_ticket_sale: '购券面额或张数不正确',
  wechat_request_error: '微信服务请求异常，请稍后重试',
  wechat_response_too_large: '微信服务响应异常，请稍后重试',
  resource_conflict: '数据已被他人修改或已存在，请刷新后重试',
  database_busy: '系统繁忙，请稍后重试',
  invalid_web_login_token: '网页登录二维码格式无效',
  web_login_not_found: '网页登录二维码无效或已过期',
  web_login_expired: '网页登录二维码已过期，请在网页端刷新',
  web_login_already_used: '该网页登录二维码已被使用',
  invalid_username: '用户名需为 3 至 32 位字母、数字或 _.-（需以字母或数字开头）',
  username_exists: '该用户名已被占用，请更换后重试',
  weak_password: '密码需为 8 至 72 位，且同时包含字母和数字',
  invalid_credentials: '用户名或密码错误',
  invalid_current_password: '当前密码不正确',
  invalid_nickname: '昵称需为 1 至 32 个字'
}

function translateError(payload) {
  if (!payload) return '请求失败'
  let message = ERROR_MESSAGES[payload.code] || payload.message || '请求失败'
  if (payload.code === 'internal_error' && payload.request_id) {
    message = `${message}（编号 ${payload.request_id}）`
  }
  return message
}

function request(method, path, data) {
  const snapshot = session.capture()
  const token = snapshot.token

  return new Promise((resolve, reject) => {
    wx.request({
      url: `${config.baseURL}${path}`,
      method,
      data,
      timeout: config.requestTimeout || 15000,
      header: {
        'Content-Type': 'application/json',
        Authorization: token ? `Bearer ${token}` : ''
      },
      success(res) {
        if (!session.isCurrent(snapshot)) {
          reject(session.changedError())
          return
        }
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data)
          return
        }

        const payload = res.data && res.data.error ? res.data.error : null
        const message = translateError(payload)
        const error = new Error(message)
        error.code = payload ? payload.code : ''
        error.requestId = payload ? (payload.request_id || '') : ''
        error.statusCode = res.statusCode
        reject(error)
      },
      fail(err) {
        if (!session.isCurrent(snapshot)) {
          reject(session.changedError())
          return
        }
        const detail = err && err.errMsg ? err.errMsg : ''
        if (detail.indexOf('timeout') >= 0) {
          reject(new Error('请求超时，可直接重试'))
          return
        }
        if (detail.indexOf('request:fail') >= 0) {
          reject(new Error('网络连接失败，请检查网络后重试'))
          return
        }
        reject(new Error(detail || '网络请求失败'))
      }
    })
  })
}

module.exports = {
  translateError,
  get(path) {
    return request('GET', path)
  },
  post(path, data) {
    return request('POST', path, data)
  },
  put(path, data) {
    return request('PUT', path, data)
  },
  delete(path, data) {
    return request('DELETE', path, data)
  }
}
