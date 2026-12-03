const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const rootDir = path.join(__dirname, '../..')

function loadModule(relPath, mocks = {}, globals = {}) {
  const fullPath = path.join(rootDir, relPath)
  const mod = { exports: {} }
  const sandbox = Object.assign({
    module: mod,
    exports: mod.exports,
    require: id => {
      if (Object.prototype.hasOwnProperty.call(mocks, id)) {
        return mocks[id]
      }
      const resolved = path.resolve(path.dirname(fullPath), id)
      return require(resolved)
    }
  }, globals)
  vm.runInNewContext(fs.readFileSync(fullPath, 'utf8'), sandbox)
  return mod.exports
}

function loadPage(relPath, mocks = {}, wxMock = {}) {
  let page = null
  const fullPath = path.join(rootDir, relPath)
  vm.runInNewContext(fs.readFileSync(fullPath, 'utf8'), {
    require: id => {
      if (Object.prototype.hasOwnProperty.call(mocks, id)) {
        return mocks[id]
      }
      const resolved = path.resolve(path.dirname(fullPath), id)
      return require(resolved)
    },
    Page: value => { page = value },
    wx: Object.assign({ showToast() {}, stopPullDownRefresh() {} }, wxMock)
  })
  page.data = JSON.parse(JSON.stringify(page.data))
  page.setData = update => Object.assign(page.data, update)
  return page
}

test('schedule.toISO rejects calendar rollover and malformed strings', () => {
  const schedule = loadModule('miniprogram/utils/schedule.js')
  assert.equal(schedule.toISO({ schedule_enabled: false }), null)
  assert.equal(schedule.toISO({ schedule_enabled: true, sale_start_date: '2026-02-31', sale_start_time: '12:00' }), '')
  assert.equal(schedule.toISO({ schedule_enabled: true, sale_start_date: '', sale_start_time: '' }), '')
  assert.equal(schedule.toISO({ schedule_enabled: true, sale_start_date: '2026-13-01', sale_start_time: '12:00' }), '')
  assert.equal(schedule.toISO({ schedule_enabled: true, sale_start_date: '2026-06-15', sale_start_time: '25:00' }), '')

  const valid = schedule.toISO({ schedule_enabled: true, sale_start_date: '2026-06-15', sale_start_time: '14:30' })
  assert.ok(valid && valid.endsWith('Z'))
  const parsed = new Date(valid)
  assert.equal(parsed.getFullYear(), 2026)
  assert.equal(parsed.getMonth(), 5)
  assert.equal(parsed.getDate(), 15)
  assert.equal(parsed.getHours(), 14)
  assert.equal(parsed.getMinutes(), 30)
})

test('request.js translates backend errors to Chinese while preserving code and statusCode', async () => {
  const request = loadModule('miniprogram/utils/request.js', {
    './config': { baseURL: 'https://example.test/api/v1', requestTimeout: 5000 },
    './session': {
      capture: () => ({ token: 'tok' }),
      isCurrent: () => true,
      changedError: () => Object.assign(new Error('changed'), { code: 'session_changed' })
    }
  }, {
    wx: {
      request(opts) {
        opts.success({
          statusCode: 409,
          data: {
            error: {
              code: 'goods_sold_out',
              message: 'goods is sold out',
              request_id: 'req-abc-123'
            }
          }
        })
      }
    }
  })

  await assert.rejects(
    request.post('/exchange/orders', {}),
    err => {
      assert.equal(err.code, 'goods_sold_out')
      assert.equal(err.statusCode, 409)
      assert.equal(err.requestId, 'req-abc-123')
      assert.ok(err.message.includes('库存不足'))
      return true
    }
  )
})

test('operationRequest.shouldDiscardOperationError clears definitive 4xx but keeps retryable errors', () => {
  const ops = loadModule('miniprogram/utils/operationRequest.js', {
    './requestId': { createRequestId: p => `${p}-1` }
  }, {
    wx: { getStorageSync() { return null }, setStorageSync() {}, removeStorageSync() {} }
  })

  assert.equal(ops.shouldDiscardOperationError(Object.assign(new Error('bad'), { statusCode: 400, code: 'invalid_name' })), true)
  assert.equal(ops.shouldDiscardOperationError(Object.assign(new Error('conflict'), { statusCode: 409, code: 'goods_request_pending' })), true)
  assert.equal(ops.shouldDiscardOperationError(Object.assign(new Error('in progress'), { statusCode: 409, code: 'idempotency_in_progress' })), false)
  assert.equal(ops.shouldDiscardOperationError(Object.assign(new Error('rate'), { statusCode: 429, code: 'rate_limited' })), false)
  assert.equal(ops.shouldDiscardOperationError(Object.assign(new Error('timeout'), { statusCode: 408 })), false)
  assert.equal(ops.shouldDiscardOperationError(Object.assign(new Error('server'), { statusCode: 500, code: 'internal_error' })), false)
  assert.equal(ops.shouldDiscardOperationError(new Error('network fail')), false)
})

test('admin-staff allows editing an existing member even when all groups are disabled', async () => {
  let updated = null
  const page = loadPage('miniprogram/pages/admin-staff/admin-staff.js', {
    '../../utils/auth': { me: async () => ({ admin_agencies: [{ agency_id: 1, agency_name: '事务所' }] }) },
    '../../utils/adminGoods': { listGroups: async () => [{ id: 10, name: '已停用团', status: 'disabled' }] },
    '../../utils/adminStaff': {
      list: async () => [],
      update: async (id, body) => { updated = { id, body } },
      save: async () => { assert.fail('should call update, not save') }
    }
  })

  page.setData({
    agencyId: 1,
    activeGroups: [],
    members: [{
      id: 99,
      user_id: 1001,
      group_id: 10,
      group_name: '已停用团',
      role: 'staff',
      status: 'normal',
      display_name: '旧名称',
      remark: '旧备注',
      updated_at: '2026-06-01T00:00:00Z'
    }]
  })

  page.editMember({ currentTarget: { dataset: { id: 99 } } })
  page.setData({ form: Object.assign({}, page.data.form, { display_name: '新名称' }) })
  await page.submit()

  assert.ok(updated, 'expected adminStaff.update to be called despite empty activeGroups')
  assert.equal(updated.id, 99)
  assert.equal(updated.body.display_name, '新名称')
})

test('point-grant-approvals recovers via retryLoad after initial loadIdentity failure', async () => {
  let authAttempts = 0
  let grantCalls = 0
  const page = loadPage('miniprogram/pages/point-grant-approvals/point-grant-approvals.js', {
    '../../utils/auth': {
      me: async () => {
        authAttempts++
        if (authAttempts === 1) throw new Error('temporary network error')
        return {
          id: 7,
          staff_groups: [{ agency_id: 1, agency_name: '一所', group_id: 3, group_name: 'A团', member_role: 'team_leader' }],
          admin_agencies: []
        }
      }
    },
    '../../utils/adminGoods': { listGroups: async () => [] },
    '../../utils/points': {
      listPointGrantRequests: async () => {
        grantCalls++
        return {
          items: [{ id: 55, user_id: 20, user_nickname: '小粉丝', submitted_by: 9, points: 10000, request_status: 'pending' }],
          next_cursor: 0,
          has_more: false
        }
      }
    }
  })

  await page.loadIdentity()
  assert.equal(page.data.reviewGroups.length, 0)
  assert.ok(page.data.error)

  await page.retryLoad()
  assert.equal(authAttempts, 2)
  assert.equal(grantCalls, 1)
  assert.equal(page.data.reviewGroups.length, 1)
  assert.equal(page.data.requests.length, 1)
  assert.equal(page.data.requests[0].target_text, '小粉丝 (#20)')
})

test('staff-goods enriches request cards with price, stock, status, limit, and description', async () => {
  const page = loadPage('miniprogram/pages/staff-goods/staff-goods.js', {
    '../../utils/auth': {
      me: async () => ({
        id: 2,
        staff_groups: [{ agency_id: 1, agency_name: '一所', group_id: 5, group_name: '星团', member_role: 'team_leader' }]
      })
    },
    '../../utils/staffGoods': {
      listGoods: async () => [],
      listTeamRequests: async () => ({
        items: [{
          id: 88,
          action: 'update',
          name: '限定特典券',
          description: '仅限主舞台兑换',
          price_points: 120,
          stock: 15,
          purchase_limit_per_user: 2,
          purchase_limit_hours: 24,
          target_status: 'on_sale',
          request_status: 'pending',
          group_name: '星团',
          submitted_by: 9,
          submitter_name: '小王'
        }],
        counts: { pending: 1, approved: 0, rejected: 0, all: 1 },
        next_cursor: 0,
        has_more: false
      }),
      listRequests: async () => ({ items: [] })
    },
    '../../utils/operationRequest': { resolve() {}, clear() {}, shouldDiscardOperationError: () => false },
    '../../utils/schedule': loadModule('miniprogram/utils/schedule.js')
  })

  await page.loadIdentity()
  assert.equal(page.data.requests.length, 1)
  const req = page.data.requests[0]
  assert.ok(req.detail_summary.includes('120 积分'))
  assert.ok(req.detail_summary.includes('库存 15'))
  assert.ok(req.detail_summary.includes('限购 2 件 / 24 小时'))
  assert.equal(req.description_text, '仅限主舞台兑换')
  assert.equal(req.can_review, true)
})
