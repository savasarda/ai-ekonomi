import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCalendarPayments } from '../src/lib/paymentCalendar.js'

const clean = text => text.replace(/\s*\[tekrar:[^\]]+\]/, '')
const projection = { id: 'planned', planId: 'plan-1', date: '2026-12-10', amount: 45, description: 'Payment' }

test('uses the recorded date and amount once when a projection and two matching records exist', () => {
  const canonical = { id: 'sub-plan-1-2026-12', date: '2026-12-11', amount: 40, description: 'Payment', status: 1 }
  const legacy = { ...canonical, id: 'legacy', description: 'Payment [tekrar:plan-1:2026-12]' }
  const next = { ...projection, id: 'next', date: '2027-01-10' }
  assert.deepEqual(buildCalendarPayments([legacy, canonical], [projection, next], clean), [
    { ...canonical, planId: 'plan-1', recorded: true },
    next
  ])
})

test('a deleted generated record does not reappear as a projection', () => {
  const deleted = { id: 'sub-plan-1-2026-12', date: '2026-12-10', description: 'Payment', status: 0 }
  assert.deepEqual(buildCalendarPayments([deleted], [projection], clean), [])
})

test('separate purchases and plans remain separate even with the same date and description', () => {
  const other = { ...projection, planId: 'plan-2', id: 'other', description: 'Another payment' }
  const ordinary = { id: 'ordinary', date: projection.date, description: projection.description, status: 1 }
  const separate = { ...ordinary, id: 'second-purchase' }
  assert.deepEqual(buildCalendarPayments([ordinary, separate], [projection, other], clean), [
    other,
    { ...ordinary, planId: undefined, recorded: true },
    { ...separate, planId: undefined, recorded: true },
    projection
  ])
})

test('keeps actual dates across months for moved recurring charges and installment expenses', () => {
  const moved = { id: 'sub-plan-1-2026-12', date: '2027-01-02', amount: 45, description: 'Payment', status: 1 }
  const installment = { id: 'installment', date: '2026-11-09', amount: 82, description: 'Purchase (2/3)', status: 1, type: 'taksitli' }
  const refund = { id: 'refund', date: '2026-11-13', amount: -82, description: 'Refund', status: 1 }
  const income = { ...installment, id: 'income', type: 'gelir' }
  const deleted = { ...installment, id: 'deleted', status: 0 }
  assert.deepEqual(buildCalendarPayments([moved, income, installment, refund, deleted], [projection], clean).map(({ id, date, amount }) => [id, date, amount]), [
    ['installment', '2026-11-09', 82],
    ['refund', '2026-11-13', -82],
    ['sub-plan-1-2026-12', '2027-01-02', 45]
  ])
})

test('removing a legacy linked record suppresses the same month only', () => {
  const deleted = { id: 'legacy', date: '2026-12-10', description: 'Payment [tekrar:plan-1:2026-12]', status: 0 }
  const next = { ...projection, id: 'next', date: '2027-01-10' }
  assert.deepEqual(buildCalendarPayments([deleted], [projection, next], clean), [next])
})
