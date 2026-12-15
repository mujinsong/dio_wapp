const auth = require('../../utils/auth')
const webLoginScan = require('../../utils/webLoginScan')

const ROLE_LABELS = {
  user: '会员',
  staff: '工作人员',
  team_leader: '团队负责人',
  admin: '管理员'
}

function presentUser(user) {
  if (!user || !user.id) {
    return {
      avatar_text: 'D',
      nickname_display: '未登录',
      member_no: '-',
      points_balance_display: 0,
      status_text: '-',
      role_badges: [],
      staff_groups_text: '',
      admin_agencies_text: ''
    }
  }

  const nickname = user.nickname || '微信用户'
  const roles = Array.isArray(user.roles) && user.roles.length ? user.roles : ['user']
  const roleBadges = roles.map(role => ROLE_LABELS[role] || role)
  const staffGroups = Array.isArray(user.staff_groups) ? user.staff_groups : []
  const staffGroupsText = staffGroups.map(item => {
    const label = item.group_name || `团体 #${item.group_id}`
    return item.member_role === 'team_leader' ? `${label}（负责人）` : label
  }).join('、')
  const adminAgencies = Array.isArray(user.admin_agencies) ? user.admin_agencies : []
  const adminAgenciesText = adminAgencies.map(item => item.agency_name || `事务所 #${item.agency_id}`).join('、')

  return Object.assign({}, user, {
    avatar_text: nickname.slice(0, 1).toUpperCase(),
    nickname_display: nickname,
    member_no: user.id || '-',
    points_balance_display: user.points_balance || 0,
    status_text: user.status === 'normal' ? '正常' : (user.status === 'disabled' ? '已停用' : (user.status || '-')),
    role_badges: roleBadges,
    staff_groups_text: staffGroupsText,
    admin_agencies_text: adminAgenciesText
  })
}

Page({
  data: {
    user: presentUser(null),
    loading: false,
    error: ''
  },

  onShow() {
    this.loadProfile()
  },

  onPullDownRefresh() {
    this.loadProfile().finally(() => {
      if (typeof wx.stopPullDownRefresh === 'function') wx.stopPullDownRefresh()
    })
  },

  loadProfile() {
    const token = typeof wx.getStorageSync === 'function' ? wx.getStorageSync('token') : ''
    if (!token) {
      this._loadVersion = (this._loadVersion || 0) + 1
      this.setData({ user: presentUser(null), loading: false, error: '当前未登录，请返回首页登录' })
      return Promise.resolve()
    }
    const cachedUser = wx.getStorageSync('user')
    if (cachedUser) {
      this.setData({ user: presentUser(cachedUser) })
    }
    const version = this._loadVersion = (this._loadVersion || 0) + 1
    this.setData({ loading: true, error: '' })
    return auth.me()
      .then(user => {
        if (this._unloaded || version !== this._loadVersion) return
        this.setData({ user: presentUser(user) })
      })
      .catch(err => {
        if (this._unloaded || version !== this._loadVersion || err.code === 'session_changed') return
        const expiredCodes = ['missing_token', 'invalid_token', 'user_disabled']
        if (expiredCodes.indexOf(err.code) >= 0) {
          auth.logout()
          this.setData({ user: presentUser(null), error: err.message || '登录已失效' })
          return
        }
        const message = err.message || '账户信息加载失败'
        this.setData({ error: message })
      })
      .finally(() => {
        if (!this._unloaded && version === this._loadVersion) {
          this.setData({ loading: false })
        }
      })
  },

  copyMemberNo() {
    const memberNo = this.data.user && this.data.user.member_no
    if (!memberNo || memberNo === '-') return
    if (typeof wx.setClipboardData === 'function') {
      wx.setClipboardData({ data: String(memberNo) })
    }
  },

  scanWebLogin() {
    return webLoginScan.scanAndConfirmWebLogin()
  },

  onUnload() {
    this._unloaded = true
    this._loadVersion = (this._loadVersion || 0) + 1
  }
})
