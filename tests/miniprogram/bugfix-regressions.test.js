const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function fixture() {
  const storage = new Map([['token', 'token-1'], ['user', { id: 1, points_balance: 100 }]])
  const app = { globalData: { user: storage.get('user') } }
  const cleared = []
  const wx = {
    env: { USER_DATA_PATH: '/user-data' },
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    showToast() {},
    showModal() {},
    navigateTo() {},
    setNavigationBarTitle() {}
  }
  function loadUtil(name, dependencies = {}) {
    const module = { exports: {} }
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../miniprogram/utils', `${name}.js`), 'utf8'), {
      module, wx, require: dep => dependencies[dep]
    })
    return module.exports
  }
  const session = loadUtil('session')
  function loadPage(name, dependencies = {}, extraGlobals = {}) {
    let page
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../miniprogram/pages', name, `${name}.js`), 'utf8'), Object.assign({
      Page: value => { page = value },
      wx,
      getApp: () => app,
      require: dep => dep.endsWith('/session') ? session : dependencies[dep],
      setTimeout() {},
      clearTimeout() {},
      setInterval() { return 1 },
      clearInterval() {}
    }, extraGlobals))
    page.data = JSON.parse(JSON.stringify(page.data))
    page.setData = update => Object.assign(page.data, update)
    return page
  }
  return { storage, app, cleared, wx, session, loadUtil, loadPage }
}

for (const name of ['shop', 'goods-detail']) {
  test(`${name}: clears pending operation on definitive 4xx rejection but retains it on network failure`, async () => {
    const f = fixture()
    const calls = []
    const cleared = []
    const page = f.loadPage(name, {
      '../../utils/auth': { me: () => Promise.resolve({ id: 1, points_balance: 100 }) },
      '../../utils/shop': {
        exchangeGoods: (...args) => new Promise((resolve, reject) => calls.push({ args, resolve, reject }))
      },
      '../../utils/operationRequest': {
        resolve: () => ({ id: 'ex-req-1', fingerprint: '{"goods_id":5}' }),
        clear: (...args) => cleared.push(args)
      },
      '../../utils/exchangeRecovery': { recover() {} }
    })
    const goods = { id: 5, price_points: 20, stock: 1, can_buy: true, name: 'Item' }
    Object.assign(page.data, { user: { id: 1, points_balance: 100 }, goods: name === 'shop' ? [goods] : goods, allGoods: [goods] })

    const networkAttempt = page.submitExchange(goods)
    calls[0].reject(new Error('请求超时，可直接重试'))
    await networkAttempt
    assert.equal(cleared.length, 0)
    assert.equal(page.data.pendingExchangeRequest.id, 'ex-req-1')

    const rejectedAttempt = page.submitExchange(goods)
    calls[1].reject(Object.assign(new Error('goods is sold out'), { code: 'goods_sold_out' }))
    await rejectedAttempt
    assert.equal(cleared.length, 1)
    assert.equal(cleared[0][1], 'ex-req-1')
    assert.equal(page.data.pendingExchangeRequest, null)
  })
}

test('shop: preserves selected group tab across refreshes while group still exists', async () => {
  const f = fixture()
  const page = f.loadPage('shop', {
    '../../utils/auth': { me: () => Promise.resolve({ id: 1, points_balance: 100 }) },
    '../../utils/shop': {
      listGroups: () => Promise.resolve([{ id: 10, name: 'A团' }, { id: 20, name: 'B团' }]),
      listGoods: () => Promise.resolve([{ id: 1, group_id: 10, name: 'A品', price_points: 10, stock: 2 }, { id: 2, group_id: 20, name: 'B品', price_points: 10, stock: 2 }])
    },
    '../../utils/operationRequest': { resolve() {}, clear() {} },
    '../../utils/exchangeRecovery': { recover() {} }
  })
  page.data.activeGroupId = 20
  await page.loadPage()
  assert.equal(page.data.activeGroupId, 20)
  assert.deepEqual(page.data.goods.map(g => g.id), [2])
})

test('admin-operations: ignores stale tab response when switching between sales and orders', async () => {
  const f = fixture()
  const salesCalls = []
  const ordersCalls = []
  const page = f.loadPage('admin-operations', {
    '../../utils/auth': { me: () => Promise.resolve({ admin_agencies: [{ agency_id: 1, agency_name: 'A' }] }) },
    '../../utils/adminOperations': {
      listSales: () => new Promise((resolve, reject) => salesCalls.push({ resolve, reject })),
      listOrders: () => new Promise((resolve, reject) => ordersCalls.push({ resolve, reject }))
    }
  })
  page.data.agencyId = 1
  const first = page.loadItems(true)
  page.setType({ currentTarget: { dataset: { type: 'orders' } } })
  ordersCalls[0].resolve({ items: [{ id: 9, order_no: 'ORD-9', goods_name: '票', status: 'pending' }], next_cursor: 0, has_more: false })
  await new Promise(resolve => setImmediate(resolve))
  salesCalls[0].resolve({ items: [{ id: 1, sale_no: 'SALE-1', points: 50, request_status: 'approved' }], next_cursor: 0, has_more: false })
  await first
  assert.equal(page.data.activeType, 'orders')
  assert.equal(page.data.items.length, 1)
  assert.equal(page.data.items[0].order_no, 'ORD-9')
})

test('identity-qr: unloading before QR response resolves does not start timer or leak file', async () => {
  const f = fixture()
  let resolveQR
  let writeCallback
  let intervalsStarted = 0
  const unlinked = []
  f.wx.getFileSystemManager = () => ({
    writeFile(options) { writeCallback = options },
    unlink(options) { unlinked.push(options.filePath) }
  })
  const page = f.loadPage('identity-qr', {
    '../../utils/points': {
      createIdentityQRCode: () => new Promise(resolve => { resolveQR = resolve })
    }
  }, {
    setInterval() { intervalsStarted++; return 1 }
  })
  page.createQRCode()
  page.onUnload()
  resolveQR({ qr_image: 'data:image/png;base64,AAAA', expires_at: new Date(Date.now() + 60000).toISOString() })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(intervalsStarted, 0)
  assert.equal(writeCallback, undefined)
  assert.equal(unlinked.length, 0)
})

test('exchange-order-detail: onShow preserves existing redeem QR without rotating token', async () => {
  const f = fixture()
  let qrCalls = 0
  const page = f.loadPage('exchange-order-detail', {
    '../../utils/shop': {
      getOrder: () => Promise.resolve({ id: 42, status: 'pending', order_no: 'EX-42', goods_name: 'Item', points_cost: 20 }),
      createRedeemQRCode: () => { qrCalls++; return Promise.resolve({ token: 'tok-1', qr_image: 'data:image/png;base64,AA' }) }
    },
    '../../utils/operationRequest': { resolve: () => ({ id: 'cancel-1' }), clear() {} }
  })
  page.data.orderId = 42
  await page.loadDetail(false)
  assert.equal(qrCalls, 1)
  assert.equal(page.data.redeemQR.token, 'tok-1')
  await page.onShow()
  assert.equal(qrCalls, 1)
  assert.equal(page.data.redeemQR.token, 'tok-1')
})

test('adminOperations.downloadCSV: rejects stale session and maps HTTP 429 cleanly', async () => {
  const f = fixture()
  let downloadOpts
  f.wx.downloadFile = opts => { downloadOpts = opts }
  const ops = f.loadUtil('adminOperations', {
    './request': {},
    './config': { baseURL: 'https://local.test' },
    './session': f.session
  })
  const p1 = ops.downloadCSV('sales', { agency_id: 1 })
  downloadOpts.success({ statusCode: 429 })
  await assert.rejects(p1, /过于频繁/)

  const p2 = ops.downloadCSV('sales', { agency_id: 1 })
  f.session.invalidate()
  downloadOpts.success({ statusCode: 200, tempFilePath: '/tmp/a.csv' })
  await assert.rejects(p2, { code: 'session_changed' })
})
