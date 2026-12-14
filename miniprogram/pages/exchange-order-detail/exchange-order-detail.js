const shop = require('../../utils/shop')
const operationRequest = require('../../utils/operationRequest')
const session = require('../../utils/session')

const TERMINAL_CANCEL_CODES = [
  'invalid_order',
  'order_not_found',
  'order_already_redeemed',
  'order_not_cancelable',
  'order_expired',
  'goods_stock_limit',
  'points_balance_limit'
]

const statusText = {
  pending: '待核销',
  redeemed: '已核销',
	canceled: '已取消',
	expired: '已过期'
}

function formatTime(raw) {
  if (!raw) {
    return '-'
  }
  const date = new Date(raw)
  if (!Number.isFinite(date.getTime())) {
    return '-'
  }
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function presentOrder(order) {
  const status = order.status || 'pending'
  return Object.assign({}, order, {
    status_text: statusText[status] || status,
    status_class: `status-pill ${status}`,
    created_text: formatTime(order.created_at),
    redeemed_text: order.redeemed_at ? formatTime(order.redeemed_at) : '',
    canceled_text: order.canceled_at ? formatTime(order.canceled_at) : '',
	expires_text: order.expires_at ? formatTime(order.expires_at) : '',
	expired_text: order.expired_at ? formatTime(order.expired_at) : '',
    points_text: `${order.points_cost || 0} PTS`,
    group_label: order.group_name || '默认团体',
    can_redeem: status === 'pending',
    can_cancel: status === 'pending',
	done_mark: status === 'redeemed' ? '✓' : '×',
	done_mark_class: status === 'redeemed' ? 'done-mark' : 'done-mark canceled',
	done_copy: status === 'expired'
	  ? '订单超过核销期限，积分已自动退回，商品库存已恢复'
	  : (status === 'canceled' ? '积分已原路退回，商品库存已恢复' : '订单已完成核销')
  })
}

Page({
  data: {
    orderId: 0,
    order: null,
    redeemQR: null,
    qrImage: '',
    countdownText: '',
    loading: true,
    qrLoading: false,
    canceling: false,
    pendingCancelRequest: null,
    hasOrder: false,
    error: ''
  },

  onLoad(options) {
    const orderId = Number(options.id)
    if (!orderId) {
      this.setData({ loading: false, error: '订单参数不正确' })
      return
    }
    this._expiryRetryCount = 0
    this.setData({ orderId })
    this.loadDetail()
  },

  onPullDownRefresh() {
    if (this.data.canceling) {
      wx.stopPullDownRefresh()
      return
    }
    this._expiryRetryCount = 0
    this.loadDetail(false).finally(() => wx.stopPullDownRefresh())
  },

  onShow() {
    if (this.data.hasOrder && !this.data.loading) {
      this.loadDetail(true)
    }
  },

  onHide() {
    this.clearExpiryTimer()
  },

  onUnload() {
    this._unloaded = true
    this._loadVersion = (this._loadVersion || 0) + 1
    this._qrVersion = (this._qrVersion || 0) + 1
    this.clearExpiryTimer()
    this.removeQRCodeFile(this.data.qrImage)
  },

  loadDetail(preserveQR = false) {
    if (!this.data.orderId) {
      return Promise.resolve()
    }
    const snapshot = session.capture()
    const version = this._loadVersion = (this._loadVersion || 0) + 1
    const keepQR = Boolean(preserveQR && this.data.redeemQR)
    this.clearExpiryTimer()
    if (!keepQR) {
      this.removeQRCodeFile(this.data.qrImage)
    }
    this.setData(keepQR ? { loading: true, error: '' } : { loading: true, error: '', redeemQR: null, qrImage: '' })
    return shop.getOrder(this.data.orderId)
      .then(order => {
        if (this._unloaded || version !== this._loadVersion || !session.isCurrent(snapshot)) return null
        const presented = presentOrder(order)
        if (!presented.can_redeem) {
          this.removeQRCodeFile(this.data.qrImage)
        }
        this.setData({
          order: presented,
          hasOrder: true,
          redeemQR: presented.can_redeem ? (keepQR ? this.data.redeemQR : null) : null,
          qrImage: presented.can_redeem ? (keepQR ? this.data.qrImage : '') : '',
          countdownText: ''
        })
        if (presented.can_redeem) {
          const expiresAtMs = presented.expires_at ? new Date(presented.expires_at).getTime() : NaN
          const alreadyPastExpiry = Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()
          this.startExpiryTimer(presented.expires_at)
          if (!keepQR && !alreadyPastExpiry) {
            return this.loadRedeemQRCode()
          }
        } else {
          this._expiryRetryCount = 0
        }
        return null
      })
      .catch(err => {
        if (this._unloaded || version !== this._loadVersion || err.code === 'session_changed') return
        const message = err.message || '订单加载失败'
        this.setData({ error: message, hasOrder: false })
        wx.showToast({ title: message, icon: 'none' })
      })
      .finally(() => {
        if (!this._unloaded && version === this._loadVersion) {
          this.setData({ loading: false })
        }
      })
  },

  loadRedeemQRCode() {
    if (!this.data.orderId || this.data.qrLoading) {
      return Promise.resolve()
    }
    const snapshot = session.capture()
    const version = this._qrVersion = (this._qrVersion || 0) + 1
    this.setData({ qrLoading: true, error: '' })
    return shop.createRedeemQRCode(this.data.orderId)
      .then(qr => {
        if (this._unloaded || version !== this._qrVersion || !session.isCurrent(snapshot)) return
        this.renderRedeemQRCode(qr, version, snapshot)
      })
      .catch(err => {
        if (this._unloaded || version !== this._qrVersion || err.code === 'session_changed') return
        const message = err.message || '核销码生成失败'
        this.setData({ error: message })
        wx.showToast({ title: message, icon: 'none' })
        if (err.code === 'order_not_pending' || err.code === 'order_expired') {
          this.loadDetail(false)
        }
      })
      .finally(() => {
        if (!this._unloaded && version === this._qrVersion) {
          this.setData({ qrLoading: false })
        }
      })
  },

  renderRedeemQRCode(qr, version, snapshot) {
    const raw = qr && qr.qr_image ? qr.qr_image : ''
    if (!raw || raw.indexOf('base64,') < 0 || !wx.getFileSystemManager || !wx.env || !wx.env.USER_DATA_PATH) {
      this.setData({ redeemQR: qr, qrImage: raw })
      return
    }
    const base64Data = raw.split('base64,')[1]
    const filePath = `${wx.env.USER_DATA_PATH}/redeem-qr-${this.data.orderId}-${Date.now()}.png`
    wx.getFileSystemManager().writeFile({
      filePath,
      data: base64Data,
      encoding: 'base64',
      success: () => {
        if (this._unloaded || version !== this._qrVersion || !session.isCurrent(snapshot)) {
          this.removeQRCodeFile(filePath)
          return
        }
        const previousImage = this.data.qrImage
        this.setData({ redeemQR: qr, qrImage: filePath })
        this.removeQRCodeFile(previousImage)
      },
      fail: () => {
        if (this._unloaded || version !== this._qrVersion || !session.isCurrent(snapshot)) return
        this.setData({ redeemQR: qr, qrImage: raw })
      }
    })
  },

  startExpiryTimer(expiresAt) {
    this.clearExpiryTimer()
    const expiresAtMs = new Date(expiresAt).getTime()
    if (!Number.isFinite(expiresAtMs)) {
      return
    }
    const update = () => {
      if (this._unloaded) {
        this.clearExpiryTimer()
        return
      }
      const remainingSeconds = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000))
      if (remainingSeconds <= 0) {
        this.clearExpiryTimer()
        const retryCount = this._expiryRetryCount || 0
        if (retryCount < 3) {
          this._expiryRetryCount = retryCount + 1
          this.setData({ countdownText: '已过核销截止时间，正在同步状态' })
          this._expiryRetryTimer = setTimeout(() => {
            this._expiryRetryTimer = null
            if (!this._unloaded) {
              this.loadDetail(false)
            }
          }, 2000 * this._expiryRetryCount)
        } else {
          this.setData({ countdownText: '已过核销截止时间，请下拉刷新状态' })
        }
        return
      }
      const hours = Math.floor(remainingSeconds / 3600)
      const minutes = Math.floor((remainingSeconds % 3600) / 60)
      const seconds = remainingSeconds % 60
      const pad = value => String(value).padStart(2, '0')
      const text = hours > 0
        ? `剩余 ${hours}小时${pad(minutes)}分${pad(seconds)}秒`
        : `剩余 ${minutes}分${pad(seconds)}秒`
      this.setData({ countdownText: text })
    }
    update()
    if (expiresAtMs > Date.now() && !this._unloaded) {
      this.expiryTimer = setInterval(update, 1000)
    }
  },

  clearExpiryTimer() {
    if (this.expiryTimer) {
      clearInterval(this.expiryTimer)
      this.expiryTimer = null
    }
    if (this._expiryRetryTimer) {
      clearTimeout(this._expiryRetryTimer)
      this._expiryRetryTimer = null
    }
  },

  removeQRCodeFile(filePath) {
    if (!filePath || !wx.getFileSystemManager || !wx.env || !wx.env.USER_DATA_PATH || filePath.indexOf(wx.env.USER_DATA_PATH) !== 0) {
      return
    }
    wx.getFileSystemManager().unlink({ filePath, fail: () => {} })
  },

  refreshQRCode() {
    this.loadRedeemQRCode()
  },

  cancelOrder() {
    if (!this.data.order || !this.data.order.can_cancel || this.data.canceling) {
      return
    }
    wx.showModal({
      title: '取消兑换',
      content: `确定取消“${this.data.order.goods_name}”吗？积分将退回账户。`,
      confirmText: '确认取消',
      confirmColor: '#b42318',
      success: result => {
        if (result.confirm) {
          this.submitCancellation()
        }
      }
    })
  },

  submitCancellation() {
    if (this.data.canceling || this._unloaded) {
      return
    }
    const snapshot = session.capture()
    const operation = operationRequest.resolve('cancel', this.data.pendingCancelRequest, {
      order_id: this.data.orderId
    }, true)
    this.setData({ canceling: true, error: '', pendingCancelRequest: operation })
    shop.cancelOrder(this.data.orderId, operation.id)
      .then(result => {
        session.assertCurrent(snapshot)
        operationRequest.clear('cancel', operation.id, true)
        if (this._unloaded) return
        if (Number.isFinite(result.after_points)) {
          const cachedUser = wx.getStorageSync('user')
          if (cachedUser && typeof cachedUser === 'object') {
            const updatedUser = Object.assign({}, cachedUser, { points_balance: result.after_points })
            wx.setStorageSync('user', updatedUser)
            if (typeof getApp === 'function' && getApp() && getApp().globalData) {
              getApp().globalData.user = updatedUser
            }
          }
        }
        this.clearExpiryTimer()
        this.removeQRCodeFile(this.data.qrImage)
        this.setData({
          order: presentOrder(result.order),
          redeemQR: null,
          qrImage: '',
          countdownText: '',
          pendingCancelRequest: null
        })
        wx.showToast({ title: `已退回 ${result.order.points_cost} 积分`, icon: 'none' })
      })
      .catch(err => {
        if (this._unloaded || err.code === 'session_changed') return
        if (err && TERMINAL_CANCEL_CODES.indexOf(err.code) >= 0 && session.isCurrent(snapshot)) {
          operationRequest.clear('cancel', operation.id, true)
          this.setData({ pendingCancelRequest: null })
        }
        const messages = {
          order_already_redeemed: '订单已经核销，无法取消',
          order_not_cancelable: '当前订单无法取消',
		  order_expired: '订单已超过核销期限，积分会自动退回',
          goods_stock_limit: '商品库存已达上限，请联系工作人员处理',
          points_balance_limit: '积分余额已达上限，请联系工作人员处理'
        }
        const message = messages[err.code] || err.message || '取消订单失败'
        this.setData({ error: message })
        wx.showToast({ title: message, icon: 'none' })
        this.loadDetail(true)
      })
      .finally(() => {
        if (!this._unloaded) {
          this.setData({ canceling: false })
        }
      })
  },

  copyOrderNo() {
    const order = this.data.order
    if (!order || !order.order_no) {
      return
    }
    wx.setClipboardData({ data: order.order_no })
  },

  retry() {
    this._expiryRetryCount = 0
    this.loadDetail(false)
  },

  goBack() {
    const fallback = () => {
      if (typeof wx.reLaunch === 'function') {
        wx.reLaunch({ url: '/pages/exchange-orders/exchange-orders' })
      } else if (typeof wx.redirectTo === 'function') {
        wx.redirectTo({ url: '/pages/exchange-orders/exchange-orders' })
      }
    }
    if (typeof getCurrentPages === 'function' && getCurrentPages().length > 1) {
      wx.navigateBack({ fail: fallback })
      return
    }
    fallback()
  }
})
