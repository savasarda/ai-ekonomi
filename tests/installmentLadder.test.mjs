import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getInstallmentLadder } from '../src/lib/installmentLadder.js'

const display = description => description.replace(/\s*\[[^\]]+\]/g, '')
const purchase = { id: 'p1', type: 'taksitli', accountId: 'card', status: 1, date: '2026-12-31', amount: 1200.01, description: 'Mağaza [taksit:order] (1/2)' }
const final = { ...purchase, id: 'p2', date: '2027-01-31', amount: 1200, description: 'Mağaza [taksit:order] (2/2)' }
const refund = { ...purchase, id: 'r1', type: 'refund', date: '2027-01-05', amount: -200.01, description: 'İade [iade:order]' }

test('groups the purchase and its linked refund by posting month across years', () => {
  const unrelated = [
    { ...refund, accountId: 'other' },
    { ...refund, description: 'İade [iade:other]' },
    { ...refund, status: 0 }
  ]
  assert.deepEqual(getInstallmentLadder(purchase, [final, ...unrelated, refund, purchase], display), {
    rows: [
      { month: '2026-12', charge: 120001, refund: 0, steps: ['1/2'] },
      { month: '2027-01', charge: 120000, refund: -20001, steps: ['2/2'] }
    ],
    finalMonth: '2027-01',
    nextMonth: '2027-02',
    reduction: 99999
  })
})

test('does not report a payoff month without an active final installment', () => {
  const ladder = getInstallmentLadder(purchase, [purchase, { ...final, status: 0 }], display)
  assert.equal(ladder.finalMonth, undefined)
})
