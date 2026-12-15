const auth = require('../../utils/auth')
const points = require('../../utils/points')
const operationRequest = require('../../utils/operationRequest')
const session = require('../../utils/session')

const MAX_POINTS_PER_GRANT = 100000
const LARGE_GRANT_CONFIRM_THRESHOLD = 10000
const paymentMethods = [
  { label: '微信支付', value: 'wechat' },
  { label: '现金', value: 'cash' },
  { label: '支付宝', value: 'alipay' },
  { label: '银行卡', value: 'card' },
  { label: '其他', value: 'other' }
]

const quickCountPresets = [1, 2, 3, 5, 10]

function normalizeToken(raw) {
  const text = (raw || '').trim()
  if (!text) {
    return ''
  }
  const prefix = 'dio_identity:'
  if (text.indexOf(prefix) === 0) {
    return text.slice(prefix.length)
  }
  return text
}

function calculateQuickPoints(ticketPrice, ticketCount) {
  const price = Number(ticketPrice)
  const count = Number(ticketCount)
  if (!Number.isInteger(price) || price <= 0 || !Number.isInteger(count) || count <= 0) {
    return 0
  }
  const total = price * count
  return Number.isSafeInteger(total) ? total : 0
}

Page({
  data: {
    staffGroups: [],
    groupIndex: 0,
    selectedGroupLabel: '',
    hasStaffGroups: false,
    identityToken: '',
    rawScanText: '',
    pointMode: 'quick',
    ticketPrice: '',
    ticketCount: '',
    quickCountPresets,
    quickPoints: 0,
    paymentMethods,
    paymentMethodIndex: 0,
    selectedPaymentMethodLabel: paymentMethods[0].label,
    pointValue: '',
    remark: '',
    initialLoading: true,
    loading: false,
    pendingGrantRequest: null,
    result: null,
    error: ''
  },

  onLoad(options) {
    this._preferredGroupId = Number(options && options.group_id) || 0
    if (options && options.token) {
      let decoded = options.token
      try {
        decoded = decodeURIComponent(options.token)
      } catch (_) {}
      this.setData({
        rawScanText: decoded,
        identityToken: normalizeToken(decoded)
      })
    }
    this.loadMe()
  },

  onPullDownRefresh() {
    this.loadMe().finally(() => {
      if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh()
    })
  },

  onUnload() {
    this._unloaded = true
    this._meVersion = (this._meVersion || 0) + 1
  },

  loadMe() {
    const version = this._meVersion = (this._meVersion || 0) + 1
    this.setData({ initialLoading: true, error: '' })
    return auth.me()
      .then(user => {
        if (this._unloaded || version !== this._meVersion) return
        const staffGroups = Array.isArray(user.staff_groups) ? user.staff_groups : []
        const currentGroup = this.data.staffGroups[this.data.groupIndex]
        const targetGroupId = (currentGroup && currentGroup.group_id) || this._preferredGroupId
        let initialIndex = 0
        if (targetGroupId) {
          const found = staffGroups.findIndex(group => group.group_id === targetGroupId)
          if (found >= 0) initialIndex = found
        }
        this.setGroupState(staffGroups, initialIndex)
      })
      .catch(err => {
        if (this._unloaded || version !== this._meVersion || err.code === 'session_changed') return
        const message = err.message || '获取员工信息失败'
        this.setData({ error: message })
        wx.showToast({ title: message, icon: 'none' })
      })
      .finally(() => {
        if (!this._unloaded && version === this._meVersion) {
          this.setData({ initialLoading: false })
        }
      })
  },

  handleGroupChange(event) {
    this.setGroupState(this.data.staffGroups, Number(event.detail.value || 0))
  },

  setGroupState(staffGroups, groupIndex) {
    const group = staffGroups[groupIndex]
    this.setData({
      staffGroups,
      groupIndex,
      hasStaffGroups: staffGroups.length > 0,
      selectedGroupLabel: group ? `${group.agency_name} · ${group.group_name}` : ''
    })
  },

  handleTokenInput(event) {
    const rawScanText = event.detail.value || ''
    this.setData({
      rawScanText,
      identityToken: normalizeToken(rawScanText)
    })
  },

  handlePointInput(event) {
    this.setData({ pointValue: event.detail.value || '' })
  },

  handleModeChange(event) {
    const pointMode = event.currentTarget.dataset.mode
    if (pointMode !== 'quick' && pointMode !== 'manual') {
      return
    }
    this.setData({ pointMode, result: null, error: '' })
  },

  handleTicketPriceInput(event) {
    const ticketPrice = event.detail.value || ''
    this.setData({
      ticketPrice,
      quickPoints: calculateQuickPoints(ticketPrice, this.data.ticketCount)
    })
  },

  handleTicketCountInput(event) {
    const ticketCount = event.detail.value || ''
    this.setData({
      ticketCount,
      quickPoints: calculateQuickPoints(this.data.ticketPrice, ticketCount)
    })
  },

  selectTicketCount(event) {
    const ticketCount = String(event.currentTarget.dataset.count || '')
    this.setData({
      ticketCount,
      quickPoints: calculateQuickPoints(this.data.ticketPrice, ticketCount)
    })
  },

  handlePaymentMethodChange(event) {
    const paymentMethodIndex = Number(event.detail.value || 0)
    const method = this.data.paymentMethods[paymentMethodIndex] || this.data.paymentMethods[0]
    this.setData({
      paymentMethodIndex,
      selectedPaymentMethodLabel: method.label
    })
  },

  handleRemarkInput(event) {
    this.setData({ remark: event.detail.value || '' })
  },

  scanCode() {
    wx.scanCode({
      onlyFromCamera: true,
      scanType: ['qrCode'],
      success: res => {
        const rawScanText = (res.result || '').trim()
        if (rawScanText.indexOf('dio_weblogin:') === 0) {
          wx.showToast({ title: '这是网页端登录码，请在首页或会员资料中使用扫码登录网页端', icon: 'none' })
          return
        }
        if (rawScanText.indexOf('dio_redeem:') === 0) {
          wx.showModal({
            title: '识别到兑换核销码',
            content: '该二维码是会员兑换订单的核销码，是否立即前往核销页？',
            confirmText: '前往核销',
            success: modal => {
              if (modal.confirm) {
                wx.redirectTo({ url: `/pages/staff-redeem-order/staff-redeem-order?token=${encodeURIComponent(rawScanText)}` })
              }
            }
          })
          return
        }
        this.setData({
          rawScanText,
          identityToken: normalizeToken(rawScanText),
          result: null,
          error: ''
        })
      },
      fail: err => {
        const message = err && err.errMsg && err.errMsg.indexOf('cancel') >= 0 ? '已取消扫码' : '扫码失败'
        wx.showToast({ title: message, icon: 'none' })
      }
    })
  },

  submit() {
    if (this.data.loading) {
      return
    }
    const group = this.data.staffGroups[this.data.groupIndex]
    const isQuickMode = this.data.pointMode === 'quick'
    const ticketPrice = Number(this.data.ticketPrice)
    const ticketCount = Number(this.data.ticketCount)
    const pointValue = isQuickMode
      ? calculateQuickPoints(this.data.ticketPrice, this.data.ticketCount)
      : Number(this.data.pointValue)

    if (!group) {
      wx.showToast({ title: '当前账号没有员工团体权限', icon: 'none' })
      return
    }
    if (!this.data.identityToken) {
      wx.showToast({ title: '请先扫描用户二维码', icon: 'none' })
      return
    }
    if (isQuickMode && (!Number.isInteger(ticketPrice) || ticketPrice <= 0)) {
      wx.showToast({ title: '请输入正确的单张面额', icon: 'none' })
      return
    }
    if (isQuickMode && (!Number.isInteger(ticketCount) || ticketCount <= 0)) {
      wx.showToast({ title: '请输入正确的购买张数', icon: 'none' })
      return
    }
    if (!Number.isInteger(pointValue) || pointValue <= 0) {
      wx.showToast({ title: '请输入正确积分', icon: 'none' })
      return
    }
    if (pointValue > MAX_POINTS_PER_GRANT) {
      wx.showToast({ title: `单次最多增加 ${MAX_POINTS_PER_GRANT} 积分`, icon: 'none' })
      return
    }

    const purchaseRemark = `线下购券：${ticketPrice}元 × ${ticketCount}张`
    const remark = isQuickMode
      ? (this.data.remark ? `${purchaseRemark}；${this.data.remark}` : purchaseRemark)
      : this.data.remark
    const payload = Object.freeze({
      agency_id: group.agency_id,
      group_id: group.group_id,
      identity_token: this.data.identityToken,
      points: pointValue,
      grant_mode: isQuickMode ? 'ticket' : 'manual',
      ticket_unit_price: isQuickMode ? ticketPrice : 0,
      ticket_count: isQuickMode ? ticketCount : 0,
      payment_method: isQuickMode
        ? (this.data.paymentMethods[this.data.paymentMethodIndex] || this.data.paymentMethods[0]).value
        : '',
      remark
    })
    const snapshot = session.capture()

    if (pointValue >= LARGE_GRANT_CONFIRM_THRESHOLD) {
      const requiresApproval = group.member_role !== 'team_leader'
      wx.showModal({
        title: requiresApproval ? '提交大额审批' : '确认大额积分',
        content: requiresApproval
          ? `本次 ${pointValue} 积分将提交团队负责人审批，通过后才会入账。`
          : `本次将增加 ${pointValue} 积分，请核对金额和张数。`,
        confirmText: requiresApproval ? '提交审批' : '确认发放',
        success: res => {
          if (res.confirm && !this._unloaded && session.isCurrent(snapshot)) {
            this.grantPoints(payload, snapshot)
          }
        }
      })
      return
    }

    this.grantPoints(payload, snapshot)
  },

  grantPoints(payload, snapshot = session.capture()) {
    if (this.data.loading || this._unloaded || !session.isCurrent(snapshot)) {
      return
    }
    const operation = operationRequest.resolve('points', this.data.pendingGrantRequest, payload)
    this.setData({ loading: true, error: '', result: null, pendingGrantRequest: operation })
    points.staffAddPoints(Object.assign({}, payload, { request_id: operation.id }))
      .then(result => {
        if (this._unloaded || !session.isCurrent(snapshot)) return
        this.setData({
          result,
          pointValue: '',
          ticketCount: '',
          quickPoints: 0,
          remark: '',
          identityToken: '',
          rawScanText: '',
          pendingGrantRequest: null
        })
        wx.showToast({
          title: result.pending_approval ? '已提交负责人审批' : '加积分成功',
          icon: result.pending_approval ? 'none' : 'success'
        })
      })
      .catch(err => {
        if (operationRequest.shouldDiscardOperationError && operationRequest.shouldDiscardOperationError(err) && session.isCurrent(snapshot)) {
          operationRequest.clear('points', operation.id, true)
          if (!this._unloaded) this.setData({ pendingGrantRequest: null })
        }
        if (this._unloaded || err.code === 'session_changed') return
        const messages = {
          staff_daily_points_limit: '今日积分发放额度不足，请联系管理员',
          invalid_ticket_sale: '购券面额或张数不正确',
          invalid_payment_method: '请选择正确的收款方式',
          points_too_large: `单次最多增加 ${MAX_POINTS_PER_GRANT} 积分`,
          qr_token_expired: '用户二维码已过期，请重新扫码',
          qr_token_not_found: '用户二维码无效或已经使用',
          points_balance_limit: '用户积分余额已达上限',
          cannot_add_self: '不能给自己发放积分',
          staff_group_forbidden: '当前团体权限已失效',
          user_disabled: '该会员账户已停用',
          invalid_remark: '备注长度不能超过 512 字'
        }
        const message = messages[err && err.code] || err.message || '加积分失败'
        this.setData({ error: message })
        wx.showToast({ title: message, icon: 'none' })
      })
      .finally(() => {
        if (!this._unloaded) {
          this.setData({ loading: false })
        }
      })
  }
})
