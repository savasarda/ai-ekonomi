export const isIncomeTransaction = (transaction) => transaction?.type === 'gelir'

export function getReportAccountId(transaction) {
  return transaction.type === 'cash'
    ? 'cash:' + transaction.id.split(':').slice(3).join(':')
    : transaction.accountId
}

export function getMonthlyBudget({ accounts, transactions, userId, month, limit }) {
  const accountIds = new Set(accounts
    .filter(account => account.status != 0 && account.userId === userId)
    .map(account => account.id))
  accountIds.add('cash:' + userId)

  const spent = transactions
    .filter(transaction => transaction.status != 0
      && transaction.date.startsWith(month)
      && !isIncomeTransaction(transaction)
      && accountIds.has(getReportAccountId(transaction)))
    .reduce((total, transaction) => total + Number(transaction.amount), 0)

  return { spent, remaining: limit - spent }
}
