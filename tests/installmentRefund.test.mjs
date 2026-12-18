import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installmentPurchaseKey, isInstallmentPurchase, refundSchedule } from '../src/lib/installmentRefund.js'

test('a one-time refund reduces only the card balance in its posting month', () => {
  const charges = [{ date: '2026-01-10', amount: 1000 }, { date: '2026-02-10', amount: 1000 }]
  const refund = refundSchedule('1200', '2026-01-20', 1)
  assert.deepEqual(refund, [{ date: '2026-01-20', amount: -1200 }])
  const total = month => [...charges, ...refund].filter(row => row.date.startsWith(month))
    .reduce((sum, row) => sum + row.amount, 0)
  assert.equal(total('2026-01'), -200)
  assert.equal(total('2026-02'), 1000)
})

test('installment refunds preserve cents and use the first refund day where possible', () => {
  assert.deepEqual(refundSchedule('100.01', '2028-01-31', 3), [
    { date: '2028-01-31', amount: -33.34 },
    { date: '2028-02-29', amount: -33.34 },
    { date: '2028-03-31', amount: -33.33 }
  ])
  assert.deepEqual(refundSchedule('0.01', '2028-01-31', 2), [])
  assert.deepEqual(refundSchedule('100', '2026-02-29', 2), [])
})

test('numbered legacy rows identify the same purchase across months', () => {
  const key = (date, description) => installmentPurchaseKey({ date, description }, description)
  assert.equal(key('2026-12-31', 'Mağaza (1/3)'), key('2027-02-28', 'Mağaza (3/3)'))
  assert.notEqual(key('2026-12-31', 'Mağaza (1/3)'), key('2027-02-28', 'Mağaza (1/3)'))
  assert.equal(key('2026-12-31', 'Mağaza [taksit:123] (1/3)'), '123')
  assert.equal(isInstallmentPurchase({ type: 'refund', description: 'İade · Mağaza (1/3)' }), false)
})
