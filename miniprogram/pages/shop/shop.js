const auth = require('../../utils/auth')
const shop = require('../../utils/shop')
const operationRequest = require('../../utils/operationRequest')
const session = require('../../utils/session')
const exchangeRecovery = require('../../utils/exchangeRecovery')

const DEFINITIVE_EXCHANGE_REJECTIONS = [
  'invalid_goods',
  'invalid_expected_price',
  'invalid_request_id',
  'goods_not_found',
  'goods_off_sale',
  'goods_price_changed',
  'goods_not_started',
  'goods_sold_out',
  'goods_group_unavailable',
  'purchase_limit_reached',
  'insufficient_points',
  'user_not_found',
  'user_disabled'
]

function formatShortTime(raw) {
  if (!raw) return ''
  const date = new Date(raw)
  if (!Number.isFinite(date.getTime())) return ''
  const pad = value => String(value).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function presentGoods(goods, balance) {
  return goods.map(item => {
    const soldOut = item.sold_out || item.stock <= 0
    const lowStock = !soldOut && item.stock <= 5
    const purchaseLimit = Number(item.purchase_limit_per_user || 0)
    const exchangeCount = Number(item.user_exchange_count || 0)
    const limitActive = !!item.purchase_limit_active
    const limitReached = limitActive && (item.limit_reached || exchangeCount >= purchaseLimit)
    const canBuy = !soldOut && !limitReached && balance >= item.price_points
    const limitEndsText = limitActive && item.purchase_limit_ends_at ? formatShortTime(item.purchase_limit_ends_at) : ''
    return Object.assign({}, item, {
      initial: (item.name || '兑').slice(0, 1),
      has_image: Boolean(item.image_url && !item.image_failed),
      low_stock: lowStock,
      stock_text: soldOut ? '已兑完' : (lowStock ? `仅剩 ${item.stock} 件` : `剩余 ${item.stock}`),
      stock_class: lowStock ? 'stock-low' : '',
      price_text: `${item.price_points} PTS`,
      group_label: item.group_name || '未命名团体',
      has_limit: limitActive,
      limit_text: limitActive
        ? `前 ${item.purchase_limit_hours} 小时限购 ${purchaseLimit} · 已兑 ${exchangeCount}${limitEndsText ? ` · 至 ${limitEndsText}` : ''}`
        : '',
      limit_reached: limitReached,
      can_buy: canBuy,
      disabled: !canBuy,
      button_text: soldOut ? '已兑完' : (limitReached ? '已达限购' : (canBuy ? '兑换' : '积分不足'))
    })
  })
}

function presentGroupTabs(groups, activeGroupId) {
  const tabs = [{ id: 0, name: '全部', agency_name: '' }].concat(groups)
  return tabs.map(group => Object.assign({}, group, {
    tab_class: group.id === activeGroupId ? 'group-tab active' : 'group-tab'
  }))
}

Page({
  data: {
    user: null,
    balance: 0,
    groups: [],
    activeGroupId: 0,
    keyword: '',
    onlyBuyable: false,
    allGoods: [],
    goods: [],
    hasGoods: false,
    showEmpty: false,
    loading: false,
    buyingGoodsId: 0,
    pendingExchangeRequest: null,
    error: ''
  },

  onShow() {
    this.loadPage()
  },

  onPullDownRefresh() {
    this.loadPage().finally(() => wx.stopPullDownRefresh())
  },

  onHide() {
    this.clearLimitTimer()
    this.clearNavTimer()
  },

  onUnload() {
    this._unloaded = true
    this._loadVersion = (this._loadVersion || 0) + 1
    this.clearLimitTimer()
    this.clearNavTimer()
  },

  clearNavTimer() {
    if (this._navTimer) {
      clearTimeout(this._navTimer)
      this._navTimer = null
    }
  },

  loadPage() {
  const version = this._loadVersion = (this._loadVersion || 0) + 1
  this.clearLimitTimer()
  this.setData({ loading: true, error: '' })
    return Promise.all([auth.me(), shop.listGroups(), shop.listGoods()])
      .then(([user, groups, goods]) => {
        if (this._unloaded || version !== this._loadVersion) return
        const balance = Number(user.points_balance || 0)
        const activeGroupId = groups.some(group => group.id === this.data.activeGroupId)
          ? this.data.activeGroupId
          : 0
        this.setData({
          user,
          balance,
          groups: presentGroupTabs(groups, activeGroupId),
          activeGroupId,
          allGoods: goods
        })
        this.applyGroup(activeGroupId, goods, balance)
        this.scheduleLimitRefresh(goods)
      })
      .catch(err => {
        if (this._unloaded || version !== this._loadVersion || err.code === 'session_changed') return
        const message = err.message || '商店加载失败'
        this.setData({ error: message })
        wx.showToast({ title: message, icon: 'none' })
      })
      .finally(() => {
        if (this._unloaded || version !== this._loadVersion) return
        this.setData({ loading: false })
      })
  },

  selectGroup(event) {
    const groupId = Number(event.currentTarget.dataset.groupId || 0)
    this.setData({
      activeGroupId: groupId,
      groups: presentGroupTabs(this.data.groups.filter(group => group.id !== 0), groupId)
    })
    this.applyGroup(groupId, this.data.allGoods, this.data.balance)
  },

  handleKeywordInput(event) {
    const keyword = event.detail.value || ''
    this.setData({ keyword })
    this.applyGroup(this.data.activeGroupId, this.data.allGoods, this.data.balance, keyword, this.data.onlyBuyable)
  },

  clearKeyword() {
    this.setData({ keyword: '' })
    this.applyGroup(this.data.activeGroupId, this.data.allGoods, this.data.balance, '', this.data.onlyBuyable)
  },

  toggleOnlyBuyable() {
    const next = !this.data.onlyBuyable
    this.setData({ onlyBuyable: next })
    this.applyGroup(this.data.activeGroupId, this.data.allGoods, this.data.balance, this.data.keyword, next)
  },

  resetFilters() {
    this.setData({ keyword: '', onlyBuyable: false })
    this.applyGroup(this.data.activeGroupId, this.data.allGoods, this.data.balance, '', false)
  },

  applyGroup(groupId, allGoods, balance, keyword = this.data.keyword, onlyBuyable = this.data.onlyBuyable) {
    const trimmed = String(keyword || '').trim().toLowerCase()
    const scoped = groupId > 0
      ? allGoods.filter(item => item.group_id === groupId)
      : allGoods
    let presented = presentGoods(scoped, balance)
    if (trimmed) {
      presented = presented.filter(item =>
        String(item.name || '').toLowerCase().indexOf(trimmed) >= 0 ||
        String(item.description || '').toLowerCase().indexOf(trimmed) >= 0 ||
        String(item.group_name || '').toLowerCase().indexOf(trimmed) >= 0
      )
    }
    if (onlyBuyable) {
      presented = presented.filter(item => item.can_buy)
    }
    this.setData({
      goods: presented,
      hasGoods: presented.length > 0,
      showEmpty: presented.length === 0
    })
  },

  scheduleLimitRefresh(goods) {
    const endTimes = goods
      .filter(item => item.purchase_limit_active && item.purchase_limit_ends_at)
      .map(item => Date.parse(item.purchase_limit_ends_at))
      .filter(value => Number.isFinite(value) && value > Date.now())
    if (endTimes.length === 0) {
      return
    }
    const delay = Math.min(Math.min.apply(null, endTimes) - Date.now() + 500, 2147483000)
    this.limitTimer = setTimeout(() => this.loadPage(), delay)
  },

  clearLimitTimer() {
    if (this.limitTimer) {
      clearTimeout(this.limitTimer)
      this.limitTimer = null
    }
  },

  openGoods(event) {
    const goodsId = Number(event.currentTarget.dataset.goodsId)
    if (!goodsId) {
      return
    }
    wx.navigateTo({ url: `/pages/goods-detail/goods-detail?id=${goodsId}` })
  },

  handleImageError(event) {
    const goodsId = Number(event && event.currentTarget && event.currentTarget.dataset && event.currentTarget.dataset.goodsId)
    if (!goodsId) return
    const allGoods = (this.data.allGoods || []).map(item => item.id === goodsId ? Object.assign({}, item, { image_failed: true }) : item)
    const goods = (this.data.goods || []).map(item => item.id === goodsId ? Object.assign({}, item, { has_image: false, image_failed: true }) : item)
    this.setData({ allGoods, goods })
  },

  exchange(event) {
  if (this.data.buyingGoodsId) {
    return
  }
    const goodsId = Number(event.currentTarget.dataset.goodsId)
    const item = this.data.goods.find(goods => goods.id === goodsId)
    if (!item || !item.can_buy) {
      return
    }

    const confirmedItem = Object.assign({}, item)
    const snapshot = session.capture()
    wx.showModal({
      title: '确认兑换',
      content: `${item.group_label} · ${item.name}\n消耗 ${item.price_points} 积分`,
      confirmText: '兑换',
      success: res => {
        if (res.confirm) {
          this.submitExchange(confirmedItem, snapshot)
        }
      }
    })
  },

  submitExchange(item, snapshot = session.capture()) {
    if (this.data.buyingGoodsId || this._unloaded || !session.isCurrent(snapshot)) return Promise.resolve()
    const payload = { goods_id: item.id }
    const operation = operationRequest.resolve('exchange', this.data.pendingExchangeRequest, payload, true)
    this.setData({
      buyingGoodsId: item.id,
      pendingExchangeRequest: operation,
      error: ''
    })
    return shop.exchangeGoods(item.id, operation.id, item.price_points)
      .then(result => {
        session.assertCurrent(snapshot)
        operationRequest.clear('exchange', operation.id, true)
        if (this._unloaded) return
        const user = Object.assign({}, this.data.user, { points_balance: result.after_points })
        const allGoods = this.data.allGoods.map(goods => {
          if (goods.id !== item.id) {
            return goods
          }
          return Object.assign({}, goods, {
            stock: result.remaining_stock,
            sold_out: result.remaining_stock <= 0,
            user_exchange_count: result.user_exchange_count,
            limit_reached: goods.purchase_limit_active && goods.purchase_limit_per_user > 0 && result.user_exchange_count >= goods.purchase_limit_per_user
          })
        })
        wx.setStorageSync('user', user)
        if (typeof getApp === 'function' && getApp() && getApp().globalData) {
          getApp().globalData.user = user
        }
        this.setData({ user, balance: result.after_points, allGoods, pendingExchangeRequest: null })
        this.applyGroup(this.data.activeGroupId, allGoods, result.after_points)
        wx.showToast({ title: '兑换成功', icon: 'success' })
        if (result.order && result.order.id) {
          this.clearNavTimer()
          this._navTimer = setTimeout(() => {
            this._navTimer = null
            if (this._unloaded || !session.isCurrent(snapshot)) return
            wx.navigateTo({ url: `/pages/exchange-order-detail/exchange-order-detail?id=${result.order.id}` })
          }, 500)
        }
      })
      .catch(err => {
        if (this._unloaded || err.code === 'session_changed') return
        if (err.code === 'operation_result_archived') return exchangeRecovery.recover(this, item.id, operation, snapshot)
        if (err && DEFINITIVE_EXCHANGE_REJECTIONS.indexOf(err.code) >= 0 && session.isCurrent(snapshot)) {
          operationRequest.clear('exchange', operation.id, true)
          this.setData({ pendingExchangeRequest: null })
        }
        if (err.code === 'goods_price_changed') {
          const message = '商品积分价格已变化，请按新价格重新确认兑换'
          wx.showToast({ title: message, icon: 'none' })
          return this.loadPage().then(() => {
            if (!this._unloaded && session.isCurrent(snapshot)) this.setData({ error: message })
          })
        }
        const message = err.message === 'purchase limit reached'
          ? '已达到该商品限购数量'
          : (err.message === 'goods exchange is busy, please retry' ? '当前兑换人数较多，请稍后重试' : (err.message || '兑换失败'))
        this.setData({ error: message })
        wx.showToast({ title: message, icon: 'none' })
      })
      .finally(() => {
        if (this._unloaded) return
        this.setData({ buyingGoodsId: 0 })
      })
  }
})
