import { useLayoutEffect, useRef } from 'react'
import { ChevronRight } from 'lucide-react'
import './PeriodOverview.css'

export default function PeriodOverview({
  transactions, accounts, users, isExpense, currentMonth, month, onDetails, money, dateLabel, language,
}) {
  const english = language === 'en'
  const selected = useRef(null)
  useLayoutEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [month])

  const owners = new Map(accounts.map(account => [account.id, account.userId]))
  const months = new Map([[currentMonth, { total: 0, owners: new Set() }]])
  for (const item of transactions) {
    if (item.status !== 1 || !owners.has(item.accountId) || !isExpense(item)) continue
    const key = item.date.slice(0, 7)
    if (!months.has(key)) months.set(key, { total: 0, owners: new Set() })
    const entry = months.get(key)
    entry.total += item.amount
    entry.owners.add(owners.get(item.accountId))
  }

  const keys = [...months.keys()].sort()
  function row(key) {
    const entry = months.get(key)
    const person = users.find(user => entry.owners.has(user.id))
    return (
      <button type="button" key={key} ref={key === month ? selected : null}
        aria-current={key === currentMonth ? 'date' : undefined}
        disabled={!person} onClick={() => onDetails(key, person.id)}>
        <span>{dateLabel(new Date(key + '-01T12:00:00'), { month: 'long', year: 'numeric' })}</span>
        <b>{money(entry.total)}</b>
        {person && <ChevronRight size={16} aria-hidden="true" />}
      </button>
    )
  }

  function group(title, items) {
    return items.length > 0 && <section>
      <h3>{title}</h3>
      <div>{items.map(row)}</div>
    </section>
  }

  return (
    <div className="period-view">
      {group(english ? 'This month' : 'Bu ay', [currentMonth])}
      {group(english ? 'Past months' : 'Geçmiş aylar', keys.filter(key => key < currentMonth).reverse())}
      {group(english ? 'Upcoming months' : 'Gelecek aylar', keys.filter(key => key > currentMonth))}
    </div>
  )
}
