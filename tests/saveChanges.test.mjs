import test from 'node:test'
import assert from 'node:assert/strict'
import { createFamilySync } from '../src/lib/saveChanges.js'

function setup() {
  const calls = []
  const client = {
    from(table) {
      return {
        async upsert(rows) {
          calls.push({ table, rows })
          return { error: null }
        },
      }
    },
  }
  const sync = createFamilySync(client, 'family')
  sync.saved = {
    data: {
      users: [{ id: 'u' }],
      accounts: [{ id: 'card', userId: 'u' }],
      transactions: Array.from({ length: 1500 }, (_, id) => ({ id: String(id), amount: 25, status: 1 })),
    },
    limits: { u: 5000 },
  }
  return { client, sync, calls }
}

test('refreshing an unchanged snapshot produces no writes', async () => {
  const { sync, calls } = setup()
  sync.enqueue(sync.saved)
  await sync.writes
  assert.deepEqual(calls, [])
})

test('queued changes send only edited transactions and changed limits in order', async () => {
  const { sync, calls } = setup()
  const { data, limits } = sync.saved
  const transactions = data.transactions.slice()
  transactions[1200] = { ...transactions[1200], accountId: 'card', category: 'other', amount: 55 }
  sync.enqueue({ data: { ...data, transactions }, limits })
  sync.enqueue({ data: { ...data, transactions }, limits: { u: 6000 } })
  const deleted = transactions.slice()
  deleted[1200] = { ...deleted[1200], status: 0 }
  sync.enqueue({ data: { ...data, transactions: deleted }, limits: { u: 6000 } })
  await sync.writes
  const edited = { id: '1200', amount: 55, status: 1, account_id: 'card', family_id: 'family' }
  assert.deepEqual(calls, [
    { table: 'transactions', rows: [edited] },
    { table: 'user_limits', rows: [{ user_id: 'u', limit_amount: 6000, family_id: 'family' }] },
    { table: 'transactions', rows: [{ ...edited, status: 0 }] },
  ])
})

test('failed writes can be retried with the same ids', async t => {
  const { client, sync, calls } = setup()
  const original = sync.saved
  const next = { ...original, limits: { u: 0 } }
  const from = client.from
  client.from = () => ({ upsert: async () => ({ error: new Error('offline') }) })
  globalThis.alert = () => {}
  t.after(() => { delete globalThis.alert })
  sync.enqueue(next)
  await sync.writes
  assert.equal(sync.saved, original)
  assert.equal(sync.failed, next)
  client.from = from
  sync.retryFailed()
  await sync.writes
  assert.equal(sync.failed, null)
  assert.equal(sync.saved, next)
  assert.deepEqual(calls[0].rows, [{ user_id: 'u', limit_amount: 0, family_id: 'family' }])
})

test('manual refresh cannot replay an older failure over a newer pending change', async () => {
  const { sync, calls } = setup()
  sync.failed = sync.latest = { ...sync.saved, limits: { u: 100 } }
  const newest = { ...sync.saved, limits: { u: 200 } }
  sync.enqueue(newest)
  sync.retryFailed()
  await sync.writes
  assert.equal(sync.saved, newest)
  assert.equal(calls.length, 1)
})
