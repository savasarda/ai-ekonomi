export function recurringOccurrenceIdentity(transaction) {
  const match = transaction.description?.match(/\[tekrar:([^:\]]+):(\d{4}-\d{2})\]/)
    || String(transaction.id).match(/^sub-(.+)-(\d{4}-\d{2})$/)
  return match ? { planId: match[1], month: match[2] } : null
}

export function buildCalendarPayments(transactions, projections, cleanDescription) {
  const occupied = new Set()
  const recorded = new Map()

  for (const transaction of transactions) {
    if (transaction.type === 'gelir') continue
    const identity = recurringOccurrenceIdentity(transaction)
    const key = identity ? `plan:${identity.planId}:${identity.month}` : `transaction:${transaction.id}`
    if (identity) occupied.add(key)
    if (transaction.status === 0 || transaction.status === '0') {
      continue
    }
    const existing = recorded.get(key)
    if (existing && (!identity || String(transaction.id) !== `sub-${identity.planId}-${identity.month}`)) continue
    recorded.set(key, {
      ...transaction,
      planId: identity?.planId,
      description: cleanDescription(transaction.description),
      recorded: true
    })
  }

  return [...recorded.values(), ...projections.filter(payment =>
    !occupied.has(`plan:${payment.planId}:${payment.date.slice(0, 7)}`)
  )].sort((a, b) => a.date.localeCompare(b.date) || a.description.localeCompare(b.description))
}
