const auth = require('../../utils/auth')
const adminGoods = require('../../utils/adminGoods')
const operations = require('../../utils/adminOperations')
const session = require('../../utils/session')

const saleStatuses = [
  { label: '全部状态', value: 'all' },
  { label: '已入账', value: 'approved' },
  { label: '待审批', value: 'pending' },
  { label: '已驳回', value: 'rejected' }
]

const orderStatuses = [
  { label: '全部状态', value: 'all' },
  { label: '待核销', value: 'pending' },
  { label: '已核销', value: 'redeemed' },
  { label: '已取消', value: 'canceled' },
  { label: '已过期', value: 'expired' }
]

const saleStatusNames = {
  approved: '已入账',
  pending: '待审批',
  rejected: '已驳回'
}

const orderStatusNames = {
  pending: '待核销',
  redeemed: '已核销',
  canceled: '已取消',
  expired: '已过期'
}

const paymentNames = {
  wechat: '微信支付',
  cash: '现金',
  alipay: '支付宝',
  card: '银行卡',
  other: '其他'
}

function formatDate(date) {
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function defaultRange() {
  const end = new Date()
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 6)
  return { dateFrom: formatDate(start), dateTo: formatDate(end), maxDate: formatDate(end) }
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
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function presentSale(item) {
  const ticket = item.grant_mode === 'ticket'
  return Object.assign({}, item, {
    status_text: saleStatusNames[item.request_status] || item.request_status,
    status_class: `status-pill ${item.request_status || ''}`,
    time_text: formatTime(item.created_at),
    business_text: ticket ? `${item.ticket_unit_price} 元 × ${item.ticket_count} 张` : '手动积分',
    payment_text: ticket ? (paymentNames[item.payment_method] || '其他') : '积分录入',
    amount_text: ticket ? `¥${item.total_amount}` : '',
    correction_text: item.correction_status === 'approved' ? '已冲正' : (item.correction_status === 'pending' ? '冲正待审批' : ''),
    user_text: item.user_nickname || `会员 #${item.user_id}`,
    staff_text: item.submitter_name || `工作人员 #${item.submitted_by}`
  })
}

function presentOrder(item) {
  return Object.assign({}, item, {
    status_text: orderStatusNames[item.status] || item.status,
    status_class: `status-pill ${item.status || ''}`,
    time_text: formatTime(item.created_at),
    action_time_text: item.redeemed_at ? `核销 ${formatTime(item.redeemed_at)}` : (item.canceled_at ? `取消 ${formatTime(item.canceled_at)}` : (item.expired_at ? `过期 ${formatTime(item.expired_at)}` : '')),
    user_text: item.user_nickname || `会员 #${item.user_id}`,
    redeemer_text: item.redeemer_name ? ` · ${item.redeemer_name}` : ''
  })
}

Page({
  data: Object.assign({
    agencies: [],
    agencyIndex: 0,
    agencyId: 0,
    agencyName: '',
    groups: [{ id: 0, name: '全部团体' }],
    groupIndex: 0,
    groupLabel: '全部团体',
    activeType: 'sales',
    statusOptions: saleStatuses,
    statusIndex: 0,
    statusLabel: saleStatuses[0].label,
    keyword: '',
    items: [],
    cursor: 0,
    hasMore: false,
    loading: true,
    loadingMore: false,
    exporting: false,
    loaded: false,
    error: ''
  }, defaultRange()),

  onLoad(options) {
    const initialType = options && options.type === 'orders' ? 'orders' : 'sales'
    const statusOptions = initialType === 'orders' ? orderStatuses : saleStatuses
    this.setData(Object.assign(defaultRange(), {
      activeType: initialType,
      statusOptions,
      statusIndex: 0,
      statusLabel: statusOptions[0].label
    }))
    this._sessionSnapshot = session && typeof session.capture === 'function' ? session.capture() : null
    this.loadAdmin()
  },

  onShow() {
    if (this._sessionSnapshot && session && typeof session.isCurrent === 'function' && !session.isCurrent(this._sessionSnapshot)) {
      this._sessionSnapshot = session.capture()
      this._loadVersion = (this._loadVersion || 0) + 1
      this.setData({ items: [], agencyId: 0, agencies: [], agencyName: '', cursor: 0, hasMore: false, error: '' })
      this.loadAdmin()
    }
  },

  onUnload() {
    this._unloaded = true
    this._adminVersion = (this._adminVersion || 0) + 1
    this._loadVersion = (this._loadVersion || 0) + 1
  },

  onPullDownRefresh() {
    const action = this.data.agencyId ? this.loadItems(true) : this.loadAdmin()
    action.finally(() => {
      if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh()
    })
  },

  onReachBottom() {
    if (this.data.hasMore && !this.data.loading && !this.data.loadingMore) {
      this.loadItems(false)
    }
  },

  loadAdmin() {
    const adminVersion = this._adminVersion = (this._adminVersion || 0) + 1
    const snapshot = session && typeof session.capture === 'function' ? session.capture() : null
    const previousAgencyId = this.data.agencyId
    this.setData({ loading: true, error: '' })
    return auth.me()
      .then(user => {
        if (this._unloaded || adminVersion !== this._adminVersion || (snapshot && !session.isCurrent(snapshot))) return null
        const agencies = Array.isArray(user.admin_agencies) ? user.admin_agencies : []
        let agencyIndex = previousAgencyId ? agencies.findIndex(item => item.agency_id === previousAgencyId) : 0
        if (agencyIndex < 0) agencyIndex = 0
        const agency = agencies[agencyIndex]
        if (!agency) {
          this.setData({ agencies: [], agencyId: 0, agencyName: '', items: [], cursor: 0, hasMore: false })
          throw new Error('当前账号没有管理员权限')
        }
        this.setData({
          agencies,
          agencyId: agency.agency_id,
          agencyName: agency.agency_name,
          agencyIndex,
          groups: [{ id: 0, name: '全部团体' }],
          groupIndex: 0,
          groupLabel: '全部团体'
        })
        this.loadGroups(agency.agency_id)
        return this.loadItems(true)
      })
      .catch(err => {
        if (this._unloaded || adminVersion !== this._adminVersion || (err && err.code === 'session_changed')) return
        if (err && ['admin_forbidden', 'invalid_token', 'missing_token', 'user_disabled'].indexOf(err.code) >= 0) {
          this.setData({ agencies: [], agencyId: 0, agencyName: '', items: [], cursor: 0, hasMore: false })
        }
        this.showError(err, '管理员权限加载失败')
      })
      .finally(() => {
        if (!this._unloaded && adminVersion === this._adminVersion) {
          this.setData({ loading: false, loaded: true })
        }
      })
  },

  loadGroups(agencyId) {
    if (!agencyId || !adminGoods || typeof adminGoods.listGroups !== 'function') {
      return Promise.resolve()
    }
    return adminGoods.listGroups(agencyId)
      .then(list => {
        if (this._unloaded || this.data.agencyId !== agencyId) return
        const groups = [{ id: 0, name: '全部团体' }].concat(list || [])
        this.setData({ groups, groupIndex: 0, groupLabel: '全部团体' })
      })
      .catch(() => {})
  },

  setType(event) {
    const activeType = event.currentTarget.dataset.type
    if (activeType !== 'sales' && activeType !== 'orders') {
      return
    }
    this.setData({
      activeType,
      statusOptions: activeType === 'sales' ? saleStatuses : orderStatuses,
      statusIndex: 0,
      statusLabel: (activeType === 'sales' ? saleStatuses : orderStatuses)[0].label,
      items: [],
      cursor: 0,
      hasMore: false
    })
    this.loadItems(true)
  },

  handleAgencyChange(event) {
    const agencyIndex = Number(event.detail.value || 0)
    const agency = this.data.agencies[agencyIndex]
    this.setData({
      agencyIndex,
      agencyId: agency ? agency.agency_id : 0,
      agencyName: agency ? agency.agency_name : '',
      groups: [{ id: 0, name: '全部团体' }],
      groupIndex: 0,
      groupLabel: '全部团体'
    })
    if (agency) {
      this.loadGroups(agency.agency_id)
    }
    this.loadItems(true)
  },

  handleGroupChange(event) {
    const groupIndex = Number(event.detail.value || 0)
    const selected = this.data.groups[groupIndex] || this.data.groups[0]
    this.setData({ groupIndex, groupLabel: selected ? selected.name : '全部团体' })
    this.loadItems(true)
  },

  selectPresetDays(event) {
    const days = Number(event.currentTarget.dataset.days || 1)
    const end = new Date()
    const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - Math.max(0, days - 1))
    this.setData({
      dateFrom: formatDate(start),
      dateTo: formatDate(end),
      maxDate: formatDate(end)
    })
    this.loadItems(true)
  },

  handleDateFrom(event) {
    this.setData({ dateFrom: event.detail.value })
  },

  handleDateTo(event) {
    this.setData({ dateTo: event.detail.value })
  },

  handleStatusChange(event) {
    const statusIndex = Number(event.detail.value || 0)
    const selected = this.data.statusOptions[statusIndex] || this.data.statusOptions[0]
    this.setData({ statusIndex, statusLabel: selected.label })
    this.loadItems(true)
  },

  handleKeyword(event) {
    this.setData({ keyword: event.detail.value || '' })
  },

  applyFilters() {
    if (this.data.dateFrom > this.data.dateTo) {
      wx.showToast({ title: '开始日期不能晚于结束日期', icon: 'none' })
      return
    }
    this.loadItems(true)
  },

  currentParams(cursor) {
    const status = this.data.statusOptions[this.data.statusIndex] || this.data.statusOptions[0]
    const group = this.data.groups[this.data.groupIndex] || this.data.groups[0]
    const params = {
      agency_id: this.data.agencyId,
      date_from: this.data.dateFrom,
      date_to: this.data.dateTo,
      status: status.value,
      keyword: this.data.keyword.trim(),
      cursor: cursor || 0,
      limit: 20
    }
    if (group && group.id > 0) {
      params.group_id = group.id
    }
    return params
  },

  loadItems(reset) {
    if (!this.data.agencyId || this._unloaded) {
      return Promise.resolve()
    }
    if (!reset && (this.data.loading || this.data.loadingMore || !this.data.hasMore)) {
      return Promise.resolve()
    }
    const snapshot = session.capture()
    const version = this._loadVersion = (this._loadVersion || 0) + 1
    const activeType = this.data.activeType
    const cursor = reset ? 0 : this.data.cursor
    this.setData(reset ? { loading: true, loadingMore: false, error: '' } : { loadingMore: true, error: '' })
    const action = activeType === 'sales'
      ? operations.listSales(this.currentParams(cursor))
      : operations.listOrders(this.currentParams(cursor))
    return action
      .then(page => {
        if (this._unloaded || version !== this._loadVersion || activeType !== this.data.activeType || !session.isCurrent(snapshot)) {
          return
        }
        const next = (page.items || []).map(activeType === 'sales' ? presentSale : presentOrder)
        this.setData({
          items: reset ? next : this.data.items.concat(next),
          cursor: page.next_cursor || 0,
          hasMore: !!page.has_more
        })
      })
      .catch(err => {
        if (!this._unloaded && version === this._loadVersion && err.code !== 'session_changed') {
          this.showError(err, '业务明细加载失败')
        }
      })
      .finally(() => {
        if (!this._unloaded && version === this._loadVersion) {
          this.setData({ loading: false, loadingMore: false })
        }
      })
  },

  copyCode(event) {
    const code = event.currentTarget.dataset.code
    if (code) {
      wx.setClipboardData({ data: String(code) })
    }
  },

  openUserPoints(event) {
    const userId = Number(event.currentTarget.dataset.userId || 0)
    if (userId > 0) {
      wx.navigateTo({ url: `/pages/admin-points/admin-points?user_id=${userId}` })
    }
  },

  copyCSVFallback(filePath) {
    if (typeof wx.getFileSystemManager === 'function' && typeof wx.setClipboardData === 'function') {
      wx.getFileSystemManager().readFile({
        filePath,
        encoding: 'utf8',
        success: res => {
          if (this._unloaded) return
          wx.setClipboardData({
            data: String((res && res.data) || '').replace(/^\uFEFF/, ''),
            success: () => {
              wx.showToast({ title: '已复制 CSV 内容，可粘贴到表格查看', icon: 'none' })
            },
            fail: err => this.showError(err, '复制 CSV 内容失败')
          })
        },
        fail: err => this.showError(err, '导出文件读取失败')
      })
      return
    }
    this.showError(new Error('当前微信版本不支持转发 CSV，请升级微信后重试'), '导出失败')
  },

  exportCSV() {
    if (this.data.exporting || !this.data.agencyId) {
      return Promise.resolve()
    }
    if (this.data.dateFrom > this.data.dateTo) {
      wx.showToast({ title: '开始日期不能晚于结束日期', icon: 'none' })
      return Promise.resolve()
    }
    const snapshot = session.capture()
    const exportType = this.data.activeType
    const dateFrom = this.data.dateFrom
    const dateTo = this.data.dateTo
    const fileName = `DIO-${exportType}-${dateFrom}-${dateTo}.csv`
    this.setData({ exporting: true, error: '' })
    const params = this.currentParams(0)
    delete params.cursor
    delete params.limit
    return operations.downloadCSV(exportType, params)
      .then(filePath => {
        if (this._unloaded || !session.isCurrent(snapshot)) return
        if (typeof wx.shareFileMessage === 'function') {
          wx.shareFileMessage({
            filePath,
            fileName,
            fail: err => {
              if (this._unloaded || !session.isCurrent(snapshot)) return
              if (err && String(err.errMsg || '').indexOf('cancel') >= 0) return
              if (typeof wx.showModal === 'function') {
                wx.showModal({
                  title: '导出文件已就绪',
                  content: '可直接转发文件，或复制 CSV 内容到剪贴板。',
                  confirmText: '转发文件',
                  cancelText: '复制内容',
                  success: res => {
                    if (this._unloaded || !session.isCurrent(snapshot)) return
                    if (res.confirm) {
                      wx.shareFileMessage({ filePath, fileName, fail: () => this.copyCSVFallback(filePath) })
                    } else if (res.cancel) {
                      this.copyCSVFallback(filePath)
                    }
                  },
                  fail: () => {
                    if (!this._unloaded && session.isCurrent(snapshot)) {
                      this.copyCSVFallback(filePath)
                    }
                  }
                })
                return
              }
              this.copyCSVFallback(filePath)
            }
          })
          return
        }
        this.copyCSVFallback(filePath)
      })
      .catch(err => {
        if (!this._unloaded && session.isCurrent(snapshot) && (!err || err.code !== 'session_changed')) {
          this.showError(err, '导出失败')
        }
      })
      .finally(() => {
        if (!this._unloaded) {
          this.setData({ exporting: false })
        }
      })
  },

  showError(err, fallback) {
    const messages = {
      admin_forbidden: '没有该事务所的管理员权限',
      invalid_date_range: '日期范围无效：需为 1 至 90 天且不晚于今天',
      export_too_large: '数据超过 5000 条，请缩短日期范围'
    }
    const message = messages[err && err.code] || (err && (err.message || err.errMsg)) || fallback
    this.setData({ error: message })
    wx.showToast({ title: message, icon: 'none' })
  }
})
