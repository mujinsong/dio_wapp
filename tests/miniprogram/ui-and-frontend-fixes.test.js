const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const rootDir = path.join(__dirname, '../..')
const miniprogramDir = path.join(rootDir, 'miniprogram')

function walkFiles(dir, ext) {
  const results = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, ext))
    } else if (!ext || entry.name.endsWith(ext)) {
      results.push(full)
    }
  }
  return results
}

function createFixture(extraWx = {}) {
  const storage = new Map([['token', 'token-1'], ['user', { id: 1, points_balance: 100 }]])
  const app = { globalData: { user: storage.get('user') } }
  const toasts = []
  const modals = []
  const navigations = []
  const wx = Object.assign({
    env: { USER_DATA_PATH: '/user-data' },
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    showToast: opts => toasts.push(opts),
    showModal: opts => modals.push(opts),
    navigateTo: opts => navigations.push(opts.url),
    setNavigationBarTitle() {},
    stopPullDownRefresh() {}
  }, extraWx)

  function loadUtil(name, deps = {}) {
    const mod = { exports: {} }
    vm.runInNewContext(fs.readFileSync(path.join(miniprogramDir, 'utils', `${name}.js`), 'utf8'), {
      module: mod,
      exports: mod.exports,
      wx,
      require: id => deps[id]
    })
    return mod.exports
  }

  const session = loadUtil('session')

  function loadPage(name, deps = {}, globals = {}) {
    let page
    vm.runInNewContext(fs.readFileSync(path.join(miniprogramDir, 'pages', name, `${name}.js`), 'utf8'), Object.assign({
      Page: value => { page = value },
      wx,
      getApp: () => app,
      require: id => id.endsWith('/session') ? session : deps[id],
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      getCurrentPages: () => [{}]
    }, globals))
    page.data = JSON.parse(JSON.stringify(page.data))
    page.setData = update => Object.assign(page.data, update)
    return page
  }

  return { storage, app, toasts, modals, navigations, wx, session, loadUtil, loadPage }
}

test('static checks: wx.showModal confirmText/cancelText literals are <= 4 chars across miniprogram', () => {
  const jsFiles = walkFiles(miniprogramDir, '.js')
  for (const file of jsFiles) {
    const content = fs.readFileSync(file, 'utf8')
    const re = /\b(?:confirmText|cancelText)\s*:\s*['"]([^'"]+)['"]/g
    let m
    while ((m = re.exec(content)) !== null) {
      assert.ok(m[1].length <= 4, `${path.relative(rootDir, file)} has >4 char modal text: "${m[1]}"`)
    }
  }
})

test('static checks: zero invalid font-weight 650, double gradient stops, fileType csv, raw mini buttons, or broken attrs', () => {
  for (const file of walkFiles(miniprogramDir, '.wxss')) {
    const css = fs.readFileSync(file, 'utf8')
    assert.ok(!/font-weight\s*:\s*650/.test(css), `Invalid font-weight: 650 in ${file}`)
    assert.ok(!/linear-gradient\([^)]*\d+%\s+\d+%/.test(css) && !/linear-gradient\([^)]*\b0\s+42%/.test(css), `Double gradient stop in ${file}`)
  }
  for (const file of walkFiles(miniprogramDir, '.js')) {
    const js = fs.readFileSync(file, 'utf8')
    assert.ok(!/fileType\s*:\s*['"]csv['"]/.test(js), `Unsupported fileType csv in ${file}`)
  }
  for (const file of walkFiles(miniprogramDir, '.wxml')) {
    const wxml = fs.readFileSync(file, 'utf8')
    assert.ok(!/size="mini"/.test(wxml), `Raw size="mini" button in ${file}`)
  }

  const adminGoodsWxml = fs.readFileSync(path.join(miniprogramDir, 'pages/admin-goods/admin-goods.wxml'), 'utf8')
  const staffGoodsWxml = fs.readFileSync(path.join(miniprogramDir, 'pages/staff-goods/staff-goods.wxml'), 'utf8')
  for (const [label, content] of [['admin-goods.wxml', adminGoodsWxml], ['staff-goods.wxml', staffGoodsWxml]]) {
    assert.ok(/data-field="name"[^>]*maxlength="128"|maxlength="128"[^>]*data-field="name"/.test(content), `${label} missing maxlength=128 on name`)
    assert.ok(/data-field="image_url"[^>]*maxlength="512"|maxlength="512"[^>]*data-field="image_url"/.test(content), `${label} missing maxlength=512 on image_url`)
    assert.ok(/data-field="description"[^>]*maxlength="512"|maxlength="512"[^>]*data-field="description"/.test(content), `${label} missing maxlength=512 on description`)
  }

  const reportWxml = fs.readFileSync(path.join(miniprogramDir, 'pages/admin-report/admin-report.wxml'), 'utf8')
  assert.ok(!/metric-item wide/.test(reportWxml), 'admin-report.wxml should not have metric-item wide')

  const correctionsWxml = fs.readFileSync(path.join(miniprogramDir, 'pages/point-corrections/point-corrections.wxml'), 'utf8')
  assert.ok(!/disabled="{{reviewingId}}"/.test(correctionsWxml), 'point-corrections.wxml should compare reviewingId > 0')
  assert.ok(/disabled="{{reviewingId > 0}}"/.test(correctionsWxml))

  const shopWxml = fs.readFileSync(path.join(miniprogramDir, 'pages/shop/shop.wxml'), 'utf8')
  assert.ok(!/disabled="{{item.disabled \|\| buyingGoodsId}}"/.test(shopWxml), 'shop.wxml should compare buyingGoodsId > 0')
  assert.ok(/disabled="{{item.disabled \|\| buyingGoodsId > 0}}"/.test(shopWxml))
})

test('operationRequest: retains idempotency key on archived/401/429/busy and purges falsy items on clear', () => {
  const f = createFixture()
  const key = 'pending_operations_exchange_1'
  const op = { id: 'req-1', fingerprint: '{"goods_id":9}', actor_id: '1' }
  f.storage.set(key, [null, op, false, undefined])

  const ops = f.loadUtil('operationRequest', { './requestId': { createRequestId: () => 'new-req' } })
  for (const [statusCode, code] of [
    [409, 'operation_result_archived'],
    [401, 'invalid_token'],
    [401, 'missing_token'],
    [429, 'rate_limited'],
    [429, 'exchange_busy']
  ]) {
    assert.equal(ops.shouldDiscardOperationError(Object.assign(new Error(code), { statusCode, code })), false)
  }
  assert.equal(ops.shouldDiscardOperationError(Object.assign(new Error('bad'), { statusCode: 400, code: 'invalid_name' })), true)

  ops.clear('exchange', op.id, true)
  assert.equal(f.storage.get(key), undefined)
})

for (const name of ['shop', 'goods-detail']) {
  test(`${name}: keeps pendingExchangeRequest on exchange_busy, rate_limited, invalid_token and handles broken images`, async () => {
    const f = createFixture()
    const calls = []
    const cleared = []
    const page = f.loadPage(name, {
      '../../utils/auth': { me: () => Promise.resolve({ id: 1, points_balance: 100 }) },
      '../../utils/shop': {
        exchangeGoods: (...args) => new Promise((resolve, reject) => calls.push({ args, resolve, reject }))
      },
      '../../utils/operationRequest': {
        resolve: () => ({ id: 'ex-req-busy', fingerprint: '{"goods_id":5}' }),
        clear: (...args) => cleared.push(args)
      },
      '../../utils/exchangeRecovery': { recover() {} }
    })
    const goods = { id: 5, price_points: 20, stock: 3, has_image: true, image_url: 'https://bad.invalid/a.png', can_buy: true, name: 'Item' }
    Object.assign(page.data, { user: { id: 1, points_balance: 100 }, goods: name === 'shop' ? [goods] : goods, allGoods: [goods] })

    for (const code of ['exchange_busy', 'rate_limited', 'invalid_token']) {
      const p = page.submitExchange(goods)
      calls[calls.length - 1].reject(Object.assign(new Error(code), { code }))
      await p
      assert.equal(cleared.length, 0)
      assert.equal(page.data.pendingExchangeRequest.id, 'ex-req-busy')
    }

    if (name === 'shop') {
      page.handleImageError({ currentTarget: { dataset: { goodsId: 5 } } })
      assert.equal(page.data.goods[0].has_image, false)
      assert.equal(page.data.allGoods[0].image_failed, true)
    } else {
      page.handleImageError()
      assert.equal(page.data.goods.has_image, false)
    }
  })
}

test('exchangeRecovery: completes both flows with <= 4 char confirmText', async () => {
  const f = createFixture()
  const cleared = []
  const op = { id: 'req-rec-1', fingerprint: '{"goods_id":7}', actor_id: '1' }
  const page = { data: { pendingExchangeRequest: op }, setData(u) { Object.assign(this.data, u) } }
  const recovery = f.loadUtil('exchangeRecovery', {
    './session': f.session,
    './shop': {
      recoverExchange: () => Promise.resolve({
        completed: true,
        request_id: op.id,
        goods_id: 7,
        order: { id: 12, order_no: 'ORD-12', goods_name: '券', points_cost: 30, status: 'pending' }
      })
    },
    './operationRequest': { clear: (...args) => cleared.push(args) }
  })

  const pending = recovery.recover(page, 7, op, f.session.capture())
  await new Promise(r => setImmediate(r))
  assert.ok(f.modals[0].confirmText.length <= 4)
  f.modals[0].success({ cancel: true })
  await new Promise(r => setImmediate(r))
  assert.ok(f.modals[1].confirmText.length <= 4)
  f.modals[1].success({ confirm: true })
  await pending
  assert.equal(cleared.length, 1)
  assert.equal(page.data.pendingExchangeRequest, null)
})

test('exchange-order-detail: caps expired retries with delay instead of tight loop and handles depth-1 goBack', async () => {
  const scheduled = []
  let orderCalls = 0
  let qrCalls = 0
  let relaunched = ''
  const f = createFixture({ reLaunch: opts => { relaunched = opts.url } })
  const page = f.loadPage('exchange-order-detail', {
    '../../utils/shop': {
      getOrder: () => {
        orderCalls++
        return Promise.resolve({
          id: 99,
          status: 'pending',
          order_no: 'ORD-99',
          goods_name: '限定券',
          points_cost: 50,
          expires_at: new Date(Date.now() - 5000).toISOString()
        })
      },
      createRedeemQRCode: () => {
        qrCalls++
        return Promise.resolve({ token: 'qr-1', qr_image: 'data:image/png;base64,AA' })
      }
    },
    '../../utils/operationRequest': { resolve: () => ({ id: 'cancel-1' }), clear() {} }
  }, {
    setTimeout: (fn, ms) => { scheduled.push({ fn, ms }); return scheduled.length },
    clearTimeout() {},
    setInterval() { return 1 },
    clearInterval() {},
    getCurrentPages: () => [{}]
  })

  page.onLoad({ id: '99' })
  await new Promise(r => setImmediate(r))
  assert.equal(orderCalls, 1)
  assert.equal(qrCalls, 0)
  assert.equal(scheduled.length, 1)
  assert.equal(scheduled[0].ms, 2000)

  scheduled[0].fn()
  await new Promise(r => setImmediate(r))
  scheduled[1].fn()
  await new Promise(r => setImmediate(r))
  scheduled[2].fn()
  await new Promise(r => setImmediate(r))
  assert.equal(scheduled.length, 3)
  assert.match(page.data.countdownText, /请下拉刷新/)

  page.goBack()
  assert.equal(relaunched, '/pages/exchange-orders/exchange-orders')
})

test('goods-detail: goBack falls back to shop when page stack depth is 1', () => {
  let relaunched = ''
  const f = createFixture({ reLaunch: opts => { relaunched = opts.url } })
  const page = f.loadPage('goods-detail', {
    '../../utils/shop': {},
    '../../utils/operationRequest': {},
    '../../utils/exchangeRecovery': {}
  }, {
    getCurrentPages: () => [{}]
  })
  page.goBack()
  assert.equal(relaunched, '/pages/shop/shop')
})

test('profile: reads member_role from staff_groups to label team leaders', async () => {
  const f = createFixture()
  const page = f.loadPage('profile', {
    '../../utils/auth': {
      me: () => Promise.resolve({
        id: 7,
        nickname: '小李',
        status: 'normal',
        roles: ['user', 'staff', 'team_leader'],
        staff_groups: [
          { group_id: 1, group_name: '星光团', member_role: 'team_leader' },
          { group_id: 2, group_name: '月影团', member_role: 'staff' }
        ],
        admin_agencies: []
      })
    }
  })
  await page.loadProfile()
  assert.equal(page.data.user.staff_groups_text, '星光团（负责人）、月影团')
})

test('point-ledgers: selectFilter triggers loadPage when filtered results are empty and hasMore is true', async () => {
  const f = createFixture()
  const calls = []
  const page = f.loadPage('point-ledgers', {
    '../../utils/auth': { me: () => Promise.resolve({ points_balance: 50 }) },
    '../../utils/points': {
      listMyLedgers: (cursor, limit) => {
        calls.push([cursor, limit])
        return Promise.resolve({
          items: cursor === 0
            ? [{ id: 2, delta_points: 50, type: 'staff_add', after_points: 50, created_at: '2026-12-01T10:00:00Z' }]
            : [{ id: 1, delta_points: -20, type: 'exchange_cost', after_points: 30, created_at: '2026-12-01T09:00:00Z' }],
          next_cursor: cursor === 0 ? 2 : 0,
          has_more: cursor === 0
        })
      }
    }
  })
  await page.loadPage(true)
  assert.equal(page.data.hasMore, true)
  await page.selectFilter({ currentTarget: { dataset: { filter: 'expense' } } })
  assert.deepEqual(calls, [[0, 20], [2, 20]])
  assert.equal(page.data.visibleItems.length, 1)
  assert.equal(page.data.visibleItems[0].id, 1)
})

test('admin-goods & staff-goods: blank stock is rejected cleanly and delete/edit state stays consistent', async () => {
  const f = createFixture()
  const schedule = f.loadUtil('schedule')
  let createCalls = 0
  const adminPage = f.loadPage('admin-goods', {
    '../../utils/auth': { me: () => Promise.resolve({ admin_agencies: [{ agency_id: 1, agency_name: 'A' }] }) },
    '../../utils/adminGoods': {
      createGoods: () => { createCalls++; return Promise.resolve({}) },
      deleteGoods: () => Promise.resolve(true),
      listGroups: () => Promise.resolve([{ id: 3, name: 'G', status: 'normal' }]),
      listGoods: () => Promise.resolve([]),
      listGoodsRequests: () => Promise.resolve({ items: [], counts: {}, next_cursor: 0, has_more: false })
    },
    '../../utils/operationRequest': { resolve: () => ({ id: 'ag-1' }), clear() {}, shouldDiscardOperationError: () => false },
    '../../utils/schedule': schedule
  })
  adminPage.setData({
    adminAgencies: [{ agency_id: 1, agency_name: 'A' }],
    agencyIndex: 0,
    productGroups: [{ id: 3, name: 'G', status: 'normal' }],
    hasProductGroups: false,
    allGoods: [{ id: 44, group_id: 99, group_name: '停用团', name: '旧商品', price_points: 10, stock: 5, status: 'on_sale', updated_at: '2026-12-01T00:00:00Z' }],
    goods: [{ id: 44, group_id: 99, group_name: '停用团', name: '旧商品', price_points: 10, stock: 5, status: 'on_sale', updated_at: '2026-12-01T00:00:00Z' }]
  })

  adminPage.editGoods({ currentTarget: { dataset: { id: 44 } } })
  assert.equal(adminPage.data.showGoodsForm, true)
  assert.equal(adminPage.data.form.id, 44)

  adminPage.setData({ form: Object.assign({}, adminPage.data.form, { name: '新商品', price_points: '30', stock: '' }) })
  adminPage.submit()
  assert.equal(createCalls, 0)
  assert.ok(f.toasts.some(t => t.title.includes('库存')))

  adminPage.deleteGoods({ currentTarget: { dataset: { id: 44 } } })
  f.modals[f.modals.length - 1].success({ confirm: true })
  await new Promise(r => setImmediate(r))
  assert.equal(adminPage.data.form.id, 0)
  assert.equal(adminPage.data.showGoodsForm, false)

  let authCalls = 0
  const staffPage = f.loadPage('staff-goods', {
    '../../utils/auth': {
      me: () => {
        authCalls++
        return Promise.resolve({
          id: 9,
          staff_groups: authCalls === 1
            ? [{ agency_id: 1, agency_name: 'A', group_id: 5, group_name: '星团', member_role: 'team_leader' }]
            : [{ agency_id: 1, agency_name: 'A', group_id: 6, group_name: '新团', member_role: 'staff' }]
        })
      }
    },
    '../../utils/staffGoods': {
      listGoods: () => Promise.resolve([]),
      listTeamRequests: () => Promise.resolve({ items: [], counts: {}, next_cursor: 0, has_more: false }),
      listRequests: () => Promise.resolve({ items: [], next_cursor: 0, has_more: false })
    },
    '../../utils/operationRequest': { resolve: () => ({ id: 'sg-1' }), clear() {}, shouldDiscardOperationError: () => false },
    '../../utils/schedule': schedule
  })
  await staffPage.loadIdentity()
  staffPage.setData({ form: Object.assign({}, staffPage.data.form, { id: 77, name: '草稿' }), submitTitle: '直接保存修改' })
  await staffPage.loadIdentity()
  assert.equal(staffPage.data.form.id, 0)
  staffPage.setData({
    requests: [{ id: 101, action: 'delete', name_text: '旧券', can_review: true }]
  })
  staffPage.approveRequest({ currentTarget: { dataset: { id: 101 } } })
  assert.match(f.modals[f.modals.length - 1].content, /将被删除/)
})

test('admin-report: same-session onShow preserves reconciliation and openIssue passes ?type=orders', async () => {
  const f = createFixture()
  const page = f.loadPage('admin-report', {
    '../../utils/auth': { me: () => Promise.resolve({ admin_agencies: [{ agency_id: 1, agency_name: '一所' }] }) },
    '../../utils/adminReport': {
      overview: () => Promise.resolve({ metrics: { grant_count: 2 }, staff_stats: [], stock_movements: [] }),
      reconcile: () => Promise.resolve({ checked: 1, has_more: false, issues: [] })
    }
  })

  await page.onLoad()
  page.onShow()
  page.setData({ reconciliation: { done: true, checked: 10, issueCount: 1, issues: [{ kind: 'orders', id: 8 }] } })
  await page.onShow()
  assert.ok(page.data.reconciliation)
  assert.equal(page.data.reconciliation.checked, 10)

  page.openIssue({ currentTarget: { dataset: { kind: 'orders', id: 8 } } })
  assert.equal(f.navigations[0], '/pages/admin-operations/admin-operations?type=orders')

  const opsPage = f.loadPage('admin-operations', {
    '../../utils/auth': { me: () => Promise.resolve({ admin_agencies: [{ agency_id: 1, agency_name: '一所' }] }) },
    '../../utils/adminGoods': { listGroups: () => Promise.resolve([]) },
    '../../utils/adminOperations': { listSales: () => Promise.resolve({ items: [] }), listOrders: () => Promise.resolve({ items: [] }) }
  })
  opsPage.onLoad({ type: 'orders' })
  assert.equal(opsPage.data.activeType, 'orders')
})

test('admin-staff, staff-workbench & admin-points: clean up edit state and suppress spurious session_changed toasts', async () => {
  const f = createFixture()
  const adminStaffPage = f.loadPage('admin-staff', {
    '../../utils/auth': { me: () => Promise.resolve({ admin_agencies: [] }) },
    '../../utils/adminGoods': { listGroups: () => Promise.resolve([]) },
    '../../utils/adminStaff': { list: () => Promise.resolve([]), update: () => Promise.resolve({}), disable: () => Promise.resolve(true) }
  })
  const m = { id: 5, user_id: 10, group_id: 2, group_name: 'G', role: 'staff', status: 'normal', updated_at: 't1' }
  adminStaffPage.setData({ agencyId: 1, activeGroups: [{ id: 2, name: 'G' }], members: [m] })
  adminStaffPage.editMember({ currentTarget: { dataset: { id: 5 } } })
  assert.equal(adminStaffPage.data.editingMemberId, 5)
  adminStaffPage.disableMember(m)
  await new Promise(r => setImmediate(r))
  assert.equal(adminStaffPage.data.editingMemberId, 0)

  f.toasts.length = 0
  const wbPage = f.loadPage('staff-workbench', {
    '../../utils/auth': { me: () => Promise.reject(Object.assign(new Error('changed'), { code: 'session_changed' })) },
    '../../utils/staffWorkbench': { get: () => Promise.resolve({}) }
  })
  await wbPage.loadIdentity()
  assert.equal(f.toasts.length, 0)

  const apPage = f.loadPage('admin-points', {
    '../../utils/auth': { me: () => Promise.reject(Object.assign(new Error('changed'), { code: 'session_changed' })) },
    '../../utils/points': {},
    '../../utils/operationRequest': {}
  })
  await apPage.loadAdmin()
  assert.equal(f.toasts.length, 0)
})

test('request.js: uses production network error copy and translates added backend error codes', async () => {
  let mode = 'fail'
  let respCode = 'exchange_result_incomplete'
  const f = createFixture({
    request(opts) {
      if (mode === 'fail') {
        opts.fail({ errMsg: 'request:fail timeout?' })
        return
      }
      opts.success({ statusCode: 400, data: { error: { code: respCode, message: 'raw english' } } })
    }
  })
  const req = f.loadUtil('request', { './config': { baseURL: 'https://local.test' }, './session': f.session })
  await assert.rejects(req.get('/ping'), err => {
    assert.ok(!err.message.includes('API 已启动'))
    assert.ok(err.message.includes('超时') || err.message.includes('网络'))
    return true
  })

  f.wx.request = opts => opts.fail({ errMsg: 'request:fail connection refused' })
  await assert.rejects(req.get('/ping'), err => {
    assert.equal(err.message, '网络连接失败，请检查网络后重试')
    return true
  })

  mode = 'error'
  f.wx.request = opts => opts.success({ statusCode: 409, data: { error: { code: respCode, message: 'raw english' } } })
  for (const code of ['exchange_result_incomplete', 'export_too_large', 'invalid_keyword', 'order_goods_missing', 'resource_conflict', 'database_busy']) {
    respCode = code
    await assert.rejects(req.get('/x'), err => {
      assert.notEqual(err.message, 'raw english')
      return true
    })
  }
})

test('admin-report: shows error and resets loading on empty admin_agencies, and resets loading on session_changed', async () => {
  const f = createFixture()
  const emptyPage = f.loadPage('admin-report', {
    '../../utils/auth': { me: () => Promise.resolve({ admin_agencies: [] }) },
    '../../utils/adminReport': { overview: () => Promise.resolve({}) }
  })
  await emptyPage.loadAdmin()
  assert.equal(emptyPage.data.loading, false)
  assert.match(emptyPage.data.error, /管理员权限/)
  assert.equal(f.toasts.length, 1)

  f.toasts.length = 0
  const changedPage = f.loadPage('admin-report', {
    '../../utils/auth': { me: () => Promise.reject(Object.assign(new Error('changed'), { code: 'session_changed' })) },
    '../../utils/adminReport': { overview: () => Promise.resolve({}) }
  })
  await changedPage.loadAdmin()
  assert.equal(changedPage.data.loading, false)
  assert.equal(f.toasts.length, 0)
})

test('staff-goods: onReachBottom only fetches requests on requests tab and formats stock delta', async () => {
  const f = createFixture()
  const calls = []
  const schedule = f.loadUtil('schedule')
  const page = f.loadPage('staff-goods', {
    '../../utils/auth': {
      me: () => Promise.resolve({
        id: 2,
        staff_groups: [{ agency_id: 1, agency_name: 'A', group_id: 5, group_name: '星团', member_role: 'team_leader' }]
      })
    },
    '../../utils/staffGoods': {
      listGoods: async () => [],
      listTeamRequests: async (...args) => {
        calls.push(args)
        return {
          items: [{
            id: 91,
            action: 'update',
            name: '周边',
            price_points: 100,
            base_stock: 10,
            stock: 15,
            purchase_limit_per_user: 0,
            purchase_limit_hours: 0,
            target_status: 'on_sale',
            request_status: 'pending',
            group_name: '星团',
            submitted_by: 9
          }],
          counts: { pending: 1, approved: 0, rejected: 0, all: 1 },
          next_cursor: 5,
          has_more: true
        }
      },
      listRequests: async () => ({ items: [] })
    },
    '../../utils/operationRequest': { resolve() {}, clear() {}, shouldDiscardOperationError: () => false },
    '../../utils/schedule': schedule
  })

  await page.loadIdentity()
  assert.match(page.data.requests[0].detail_summary, /库存 10→15（按差额调整）/)
  assert.equal(calls.length, 1)

  page.setData({ activeSection: 'goods' })
  page.onReachBottom()
  assert.equal(calls.length, 1)

  page.setData({ activeSection: 'requests' })
  page.onReachBottom()
  assert.equal(calls.length, 2)
})

test('admin-goods: approval cards format stock delta when base_stock is present', async () => {
  const f = createFixture()
  const schedule = f.loadUtil('schedule')
  const page = f.loadPage('admin-goods', {
    '../../utils/auth': { me: () => Promise.resolve({ admin_agencies: [{ agency_id: 1, agency_name: 'A' }] }) },
    '../../utils/adminGoods': {
      listGroups: async () => [{ id: 3, name: 'G', status: 'normal' }],
      listGoods: async () => [],
      listGoodsRequests: async () => ({
        items: [{
          id: 12,
          action: 'update',
          name: '周边',
          price_points: 50,
          base_stock: 20,
          stock: 30,
          target_status: 'on_sale',
          request_status: 'pending',
          group_name: 'G',
          submitted_by: 5
        }],
        counts: { pending: 1, approved: 0, rejected: 0, all: 1 },
        next_cursor: 0,
        has_more: false
      })
    },
    '../../utils/operationRequest': { resolve() {}, clear() {}, shouldDiscardOperationError: () => false },
    '../../utils/schedule': schedule
  })
  await page.loadAdmin()
  assert.equal(page.data.approvalRequests[0].price_text, '50 PTS · 库存 20→30（按差额）')
})

test('admin-operations: copyCSVFallback strips leading UTF-8 BOM and sitemap restricts internal pages', () => {
  const copied = []
  const f = createFixture({
    getFileSystemManager: () => ({
      readFile: opts => opts.success({ data: '\uFEFF销售单号,积分\nS1,50' })
    }),
    setClipboardData: opts => {
      copied.push(opts.data)
      if (opts.success) opts.success()
    }
  })
  const page = f.loadPage('admin-operations', {
    '../../utils/auth': {},
    '../../utils/adminGoods': {},
    '../../utils/adminOperations': {}
  })
  page.copyCSVFallback('/tmp/export.csv')
  assert.deepEqual(copied, ['销售单号,积分\nS1,50'])

  const sitemap = JSON.parse(fs.readFileSync(path.join(miniprogramDir, 'sitemap.json'), 'utf8'))
  assert.ok(Array.isArray(sitemap.rules) && sitemap.rules.length === 4)
  assert.deepEqual(
    sitemap.rules.slice(0, 3).map(r => r.page),
    ['pages/index/index', 'pages/shop/shop', 'pages/goods-detail/goods-detail']
  )
  assert.deepEqual(sitemap.rules[3], { action: 'disallow', page: '*' })
})

test('webLoginScan: confirms valid dio_weblogin QR and rejects wrong QR or canceled modal', async () => {
  const confirmedTokens = []
  let scanResult = 'dio_identity:not-web-login'
  let modalConfirm = true
  const f = createFixture({
    scanCode: opts => opts.success({ result: scanResult }),
    showModal: opts => {
      f.modals.push(opts)
      opts.success({ confirm: modalConfirm })
    }
  })
  const webLoginScan = f.loadUtil('webLoginScan', {
    './auth': {
      confirmWebLogin: async token => { confirmedTokens.push(token) }
    }
  })

  // Wrong prefix rejected cleanly.
  const wrong = await webLoginScan.scanAndConfirmWebLogin()
  assert.equal(wrong.confirmed, false)
  assert.equal(confirmedTokens.length, 0)
  assert.match(f.toasts[f.toasts.length - 1].title, /请扫描网页端登录二维码/)

  // Cancel modal does not invoke API.
  scanResult = 'dio_weblogin:tok_12345'
  modalConfirm = false
  const canceled = await webLoginScan.scanAndConfirmWebLogin()
  assert.equal(canceled.confirmed, false)
  assert.equal(confirmedTokens.length, 0)

  // Confirm modal posts QR token.
  modalConfirm = true
  const ok = await webLoginScan.scanAndConfirmWebLogin()
  assert.equal(ok.confirmed, true)
  assert.deepEqual(confirmedTokens, ['dio_weblogin:tok_12345'])
  assert.equal(f.toasts[f.toasts.length - 1].title, '网页端已登录')
})

test('staff-add-points and staff-redeem-order guard against dio_weblogin QR mis-scans', () => {
  const fAdd = createFixture({
    scanCode: opts => opts.success({ result: 'dio_weblogin:abc123' })
  })
  const addPage = fAdd.loadPage('staff-add-points', {
    '../../utils/auth': {},
    '../../utils/points': {},
    '../../utils/operationRequest': {}
  })
  addPage.scanCode()
  assert.equal(addPage.data.identityToken, '')
  assert.match(fAdd.toasts[fAdd.toasts.length - 1].title, /网页端登录码/)

  const fRedeem = createFixture({
    scanCode: opts => opts.success({ result: 'dio_weblogin:xyz789' })
  })
  const redeemPage = fRedeem.loadPage('staff-redeem-order', {
    '../../utils/auth': {},
    '../../utils/shop': {},
    '../../utils/operationRequest': {}
  })
  redeemPage.scanCode()
  assert.equal(redeemPage.data.redeemToken, '')
  assert.match(fRedeem.toasts[fRedeem.toasts.length - 1].title, /网页端登录码/)
})
