const points = require('../../utils/points')
const session = require('../../utils/session')

function canUseUserFileSystem() {
  return typeof wx.getFileSystemManager === 'function' && Boolean(wx.env && wx.env.USER_DATA_PATH)
}

Page({
  data: {
    qr: null,
    qrImage: '',
    loading: false,
    error: '',
    expired: false,
    expiresText: ''
  },

  onLoad() {
    this.createQRCode()
  },

  onShow() {
    if (this.data.qr && !this.data.loading) {
      this.startExpiryTimer(this.data.qr.expires_at)
    }
  },

  onHide() {
    this.clearExpiryTimer()
  },

  onUnload() {
    this._unloaded = true
    this._qrVersion = (this._qrVersion || 0) + 1
    this.clearExpiryTimer()
    this.removeQRCodeFile(this.data.qrImage)
  },

  createQRCode() {
    if (this.data.loading) {
      return
    }
    const version = this._qrVersion = (this._qrVersion || 0) + 1
    const snapshot = session && typeof session.capture === 'function' ? session.capture() : null
    const previousImage = this.data.qrImage
    this.clearExpiryTimer()
    this.setData({
      qr: null,
      qrImage: '',
      loading: true,
      error: '',
      expired: false,
      expiresText: ''
    })
    this.removeQRCodeFile(previousImage)
    points.createIdentityQRCode()
      .then(qr => {
        if (this._unloaded || version !== this._qrVersion) return
        if (snapshot && !session.isCurrent(snapshot)) return
        this.startExpiryTimer(qr && qr.expires_at)
        return this.renderQRCode(qr, version, snapshot)
      })
      .catch(err => {
        if (this._unloaded || version !== this._qrVersion || err.code === 'session_changed') return
        if (snapshot && !session.isCurrent(snapshot)) return
        const message = err.message || '二维码生成失败'
        this.setData({ error: message })
        wx.showToast({ title: message, icon: 'none' })
      })
      .finally(() => {
        if (!this._unloaded && version === this._qrVersion) {
          this.setData({ loading: false })
        }
      })
  },

  renderQRCode(qr, version, snapshot) {
    if (!qr || !qr.qr_image || qr.qr_image.indexOf('base64,') < 0 || !canUseUserFileSystem()) {
      this.setData({ qr, qrImage: qr && qr.qr_image ? qr.qr_image : '' })
      return Promise.resolve()
    }

    const base64Data = qr.qr_image.split('base64,')[1]
    const filePath = `${wx.env.USER_DATA_PATH}/identity-qr-${Date.now()}.png`
    return new Promise(resolve => {
      wx.getFileSystemManager().writeFile({
        filePath,
        data: base64Data,
        encoding: 'base64',
        success: () => {
          if (this._unloaded || version !== this._qrVersion || (snapshot && !session.isCurrent(snapshot))) {
            this.removeQRCodeFile(filePath)
            resolve()
            return
          }
          const previousImage = this.data.qrImage
          this.setData({
            qr: Object.assign({}, qr, { qr_image_path: filePath }),
            qrImage: filePath
          })
          this.removeQRCodeFile(previousImage)
          resolve()
        },
        fail: () => {
          if (!this._unloaded && version === this._qrVersion && (!snapshot || session.isCurrent(snapshot))) {
            this.setData({ qr, qrImage: qr.qr_image })
          }
          resolve()
        }
      })
    })
  },

  startExpiryTimer(expiresAt) {
    this.clearExpiryTimer()
    const expiresAtMs = new Date(expiresAt).getTime()
    if (!Number.isFinite(expiresAtMs)) {
      this.setData({ expiresText: '短期有效' })
      return
    }

    const update = () => {
      const remainingSeconds = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000))
      if (remainingSeconds <= 0) {
        this.clearExpiryTimer()
        this.setData({ expired: true, expiresText: '已过期，请刷新' })
        return
      }
      const minutes = Math.floor(remainingSeconds / 60)
      const seconds = remainingSeconds % 60
      this.setData({
        expired: false,
        expiresText: `剩余 ${minutes}:${String(seconds).padStart(2, '0')}`
      })
    }

    update()
    if (!this.data.expired) {
      this.expiryTimer = setInterval(update, 1000)
    }
  },

  clearExpiryTimer() {
    if (this.expiryTimer) {
      clearInterval(this.expiryTimer)
      this.expiryTimer = null
    }
  },

  removeQRCodeFile(filePath) {
    if (!canUseUserFileSystem() || !filePath || filePath.indexOf(wx.env.USER_DATA_PATH) !== 0) {
      return
    }
    wx.getFileSystemManager().unlink({
      filePath,
      fail: () => {}
    })
  }
})
