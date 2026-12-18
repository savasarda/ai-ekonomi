export const installmentSuffix = /\s*\((\d+)\/(\d+)\)\s*$/
export const isRefund = transaction => transaction.type === 'refund'
export const isInstallmentPurchase = transaction => !isRefund(transaction) && (transaction.type === 'taksitli' ||
  transaction.description?.includes('[taksit:') || installmentSuffix.test(transaction.description || ''))

export function installmentPurchaseKey(transaction, displayDescription) {
  const group = transaction.description?.match(/\[taksit:([^\]]+)\]/)?.[1]
  if (group) return group

  const sequence = displayDescription.match(installmentSuffix)
  if (!sequence) return `row:${encodeURIComponent(transaction.id)}`
  const [year, month] = transaction.date.split('-').map(Number)
  const firstMonth = new Date(Date.UTC(year, month - Number(sequence[1]), 1)).toISOString().slice(0, 7)
  const name = displayDescription.replace(installmentSuffix, '').trim()
  return `legacy:${firstMonth}:${sequence[2]}:${encodeURIComponent(name)}`
}

export function refundSchedule(amount, firstDate, count) {
  const cents = Math.round(Number(amount) * 100)
  if (!Number.isSafeInteger(cents) || !Number.isInteger(count) || count < 1 || count > 120 || cents < count) return []
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDate)) return []
  const first = new Date(`${firstDate}T00:00:00Z`)
  if (!Number.isFinite(first.getTime()) || first.toISOString().slice(0, 10) !== firstDate) return []

  const base = Math.floor(cents / count)
  const remainder = cents % count
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(first)
    date.setUTCDate(1)
    date.setUTCMonth(first.getUTCMonth() + index + 1, 0)
    date.setUTCDate(Math.min(first.getUTCDate(), date.getUTCDate()))
    return { date: date.toISOString().slice(0, 10), amount: -(base + Number(index < remainder)) / 100 }
  })
}
