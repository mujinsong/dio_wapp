const auth = require('./auth')

function scanAndConfirmWebLogin() {
  return new Promise(resolve => {
    wx.scanCode({
      onlyFromCamera: true,
      scanType: ['qrCode'],
      success: res => {
        const raw = ((res && res.result) || '').trim()
        if (raw.indexOf('dio_weblogin:') !== 0) {
          wx.showToast({ title: '请扫描网页端登录二维码', icon: 'none' })
          resolve({ confirmed: false })
          return
        }
        wx.showModal({
          title: '确认登录网页端',
          content: '确认使用当前会员账号登录网页端？',
          confirmText: '确认登录',
          cancelText: '取消',
          success: modal => {
            if (!modal || !modal.confirm) {
              resolve({ confirmed: false })
              return
            }
            Promise.resolve(auth.confirmWebLogin(raw))
              .then(() => {
                wx.showToast({ title: '网页端已登录', icon: 'success' })
                resolve({ confirmed: true })
              })
              .catch(err => {
                if (err && err.code === 'session_changed') {
                  resolve({ confirmed: false })
                  return
                }
                wx.showToast({ title: (err && err.message) || '登录失败，请重试', icon: 'none' })
                resolve({ confirmed: false, error: err })
              })
          }
        })
      },
      fail: err => {
        const message = err && err.errMsg && err.errMsg.indexOf('cancel') >= 0 ? '已取消扫码' : '扫码失败'
        wx.showToast({ title: message, icon: 'none' })
        resolve({ confirmed: false })
      }
    })
  })
}

module.exports = {
  scanAndConfirmWebLogin
}
