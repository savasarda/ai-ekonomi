import { toSnakeCase } from './dataTransformers.js'

// State updates replace changed rows and retain the other row references.
function changedRows(previous, current) {
  if (previous === current) return []
  const saved = new Map(previous.map(row => [String(row.id), row]))
  const changed = new Map()
  for (const row of current) {
    const id = String(row.id)
    if (saved.get(id) !== row) changed.set(id, row)
  }
  return [...changed.values()]
}

async function saveChanges(client, familyId, previous, next) {
  async function upsert(table, rows) {
    if (!rows.length) return
    const { error } = await client.from(table).upsert(rows)
    if (error) throw error
  }

  for (const table of ['users', 'accounts', 'transactions']) {
    const changes = changedRows(previous.data[table], next.data[table])
    const rows = changes.map(item => {
      const row = { ...toSnakeCase(item), family_id: familyId }
      if (table === 'transactions') delete row.category
      return row
    })
    await upsert(table, rows)
  }
  if (previous.limits !== next.limits) {
    const limits = Object.entries(next.limits)
      .filter(([id, value]) => previous.limits[id] !== value)
      .map(([user_id, limit_amount]) => ({ user_id, limit_amount, family_id: familyId }))
    await upsert('user_limits', limits)
  }
}

// Serialize writes per family. Failed rows stay dirty until a later save or manual refresh.
export function createFamilySync(client, familyId) {
  const state = {
    familyId,
    refreshVersion: 0,
    saved: null,
    failed: null,
    portfolio: null,
    writes: Promise.resolve(),
    retryFailed() {
      if (state.failed && state.latest === state.failed) state.enqueue(state.failed)
    },
    enqueue(next) {
      state.latest = next
      state.writes = state.writes.then(async () => {
        try {
          await saveChanges(client, familyId, state.saved, next)
          state.saved = next
          state.failed = null
        } catch (error) {
          state.failed = next
          alert('Kaydedilemedi: ' + error.message)
        }
      })
    },
  }
  return state
}
