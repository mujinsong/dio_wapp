const request = require('./request')
const config = require('./config')
const session = require('./session')

function queryString(params) {
  return Object.keys(params)
    .filter(key => params[key] !== undefined && params[key] !== null && params[key] !== '')
    .map(key => `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`)
    .join('&')
}

function list(type, params) {
  return request.get(`/admin/operations/${type}?${queryString(params)}`).then(result => result.page)
}

function downloadError(statusCode) {
  if (statusCode === 401) return '登录已失效，请重新登录'
  if (statusCode === 403) return '没有导出权限'
  if (statusCode === 429) return '导出过于频繁，请稍后再试'
  if (statusCode === 400) return '筛选条件无效或导出超过 5000 条，请调整日期后重试'
  return '导出失败'
}

module.exports = {
  listSales(params) {
    return list('sales', params)
  },

  listOrders(params) {
    return list('orders', params)
  },

  downloadCSV(type, params) {
    const snapshot = session.capture()
    const token = snapshot.token
    const url = `${config.baseURL}/admin/operations/export?${queryString(Object.assign({}, params, { type }))}`
    return new Promise((resolve, reject) => {
      wx.downloadFile({
        url,
        timeout: config.requestTimeout || 15000,
        header: { Authorization: token ? `Bearer ${token}` : '' },
        success(res) {
          if (!session.isCurrent(snapshot)) {
            reject(session.changedError())
            return
          }
          if (res.statusCode >= 200 && res.statusCode < 300 && res.tempFilePath) {
            resolve(res.tempFilePath)
            return
          }
          reject(new Error(downloadError(res.statusCode)))
        },
        fail(err) {
          if (!session.isCurrent(snapshot)) {
            reject(session.changedError())
            return
          }
          reject(new Error((err && err.errMsg) || '导出下载失败'))
        }
      })
    })
  }
}
