import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCalendarPayments } from '../src/lib/paymentCalendar.js'

const clean = text => text.replace(/\s*\[tekrar:[^\]]+\]/, '')
const projection = { id: 'planned', planId: 'plan-1', date: '2026-12-10', amount: 45, description: 'Payment', type: 'subscription' }

test('uses the recorded date and amount once when a projection and two matching records exist', () => {
  const canonical = { id: 'sub-plan-1-2026-12', date: '2026-12-11', amount: 40, description: 'Payment', type: 'subscription', status: 1 }
  const legacy = { ...canonical, id: 'legacy', description: 'Payment [tekrar:plan-1:2026-12]' }
  const next = { ...projection, id: 'next', date: '2027-01-10' }
  assert.deepEqual(buildCalendarPayments([legacy, canonical], [projection, next], clean), [
    { ...canonical, planId: 'plan-1', recorded: true },
    next
  ])
})

test('a deleted generated record does not reappear as a projection', () => {
  const deleted = { id: 'sub-plan-1-2026-12', date: '2026-12-10', description: 'Payment', type: 'subscription', status: 0 }
  assert.deepEqual(buildCalendarPayments([deleted], [projection], clean), [])
})

test('only recurring plans appear even if purchases use the same merchant and date', () => {
  const fixed = { ...projection, planId: 'plan-2', id: 'other', description: 'Another payment', type: 'fixed' }
  const debt = { ...projection, planId: 'debt-1', id: 'loan', type: 'debt' }
  const ordinary = { id: 'ordinary', date: projection.date, description: projection.description, type: 'tek cekim', status: 1 }
  const unlinked = { ...ordinary, id: 'unlinked', type: 'subscription' }
  assert.deepEqual(buildCalendarPayments([ordinary, unlinked], [projection, fixed, debt], clean), [fixed, projection])
})

test('keeps the actual date of a recurring charge and omits installments, debt and income', () => {
  const moved = { id: 'sub-plan-1-2026-12', date: '2027-01-02', amount: 45, description: 'Payment', type: 'abonelik', status: 1 }
  const installment = { id: 'installment', date: '2026-11-09', amount: 82, description: 'Purchase (2/3)', status: 1, type: 'taksitli' }
  const linkedInstallment = { ...installment, id: 'sub-installment-2026-11' }
  const debt = { ...installment, id: 'sub-loan-2026-11', type: 'debt' }
  const income = { ...installment, id: 'income', type: 'gelir' }
  assert.deepEqual(buildCalendarPayments([moved, income, installment, linkedInstallment, debt], [projection], clean).map(({ id, date, amount }) => [id, date, amount]), [
    ['sub-plan-1-2026-12', '2027-01-02', 45]
  ])
})

test('removing a legacy linked record suppresses the same month only', () => {
  const deleted = { id: 'legacy', date: '2026-12-10', description: 'Payment [tekrar:plan-1:2026-12]', type: 'fixed', status: 0 }
  const next = { ...projection, id: 'next', date: '2027-01-10' }
  assert.deepEqual(buildCalendarPayments([deleted], [projection, next], clean), [next])
})
