App({
  onLaunch() {
    if (typeof wx !== 'undefined' && typeof wx.getUpdateManager === 'function') {
      const updateManager = wx.getUpdateManager()
      if (updateManager && typeof updateManager.onUpdateReady === 'function') {
        updateManager.onUpdateReady(() => {
          if (typeof wx.showModal === 'function') {
            wx.showModal({
              title: '发现新版本',
              content: '新版本已准备好，是否重启应用？',
              confirmText: '重启',
              cancelText: '稍后',
              success: res => {
                if (res.confirm && typeof updateManager.applyUpdate === 'function') {
                  updateManager.applyUpdate()
                }
              }
            })
          }
        })
      }
    }
  },
  globalData: {
    user: null
  }
})
