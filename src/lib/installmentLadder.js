import { installmentPurchaseKey, installmentSuffix, isInstallmentPurchase, isRefund } from './installmentRefund.js'

export function getInstallmentLadder(purchase, transactions, displayDescription) {
  const key = installmentPurchaseKey(purchase, displayDescription(purchase.description))
  const months = new Map()
  let lastChargeMonth = ''
  let finalMonth = ''

  for (const item of transactions) {
    if (item.accountId !== purchase.accountId || item.status === 0 || item.status === '0') continue
    const refund = isRefund(item) && item.description?.includes(`[iade:${key}]`)
    const description = displayDescription(item.description)
    const charge = isInstallmentPurchase(item) && installmentPurchaseKey(item, description) === key
    if (!refund && !charge) continue

    const month = item.date.slice(0, 7)
    const row = months.get(month) ?? { month, charge: 0, refund: 0, steps: [] }
    const cents = Math.round(Number(item.amount) * 100)
    if (charge) {
      row.charge += cents
      lastChargeMonth = month > lastChargeMonth ? month : lastChargeMonth
      const sequence = description.match(installmentSuffix)
      if (sequence) {
        row.steps.push(`${sequence[1]}/${sequence[2]}`)
        if (sequence[1] === sequence[2] && month > finalMonth) finalMonth = month
      }
    } else {
      row.refund += cents
    }
    months.set(month, row)
  }

  const rows = [...months.values()].sort((a, b) => a.month.localeCompare(b.month))
  // A missing final installment cannot establish when the plan ends.
  if (!finalMonth || finalMonth !== lastChargeMonth) return { rows }
  const [year, month] = finalMonth.split('-').map(Number)
  const nextMonth = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 7)
  const final = months.get(finalMonth)
  return { rows, finalMonth, nextMonth, reduction: Math.max(0, final.charge + final.refund) }
}
