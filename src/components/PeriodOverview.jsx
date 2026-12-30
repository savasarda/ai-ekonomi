import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { monthOffset } from '../lib/monthOffset'
import './PeriodOverview.css'

export default function PeriodOverview({
  transactions, accounts, users, isExpense, currentMonth, month, onDetails, money, dateLabel, language,
}) {
  const english = language === 'en'
  const selected = useRef(null)
  const [expanded, setExpanded] = useState(month)

  const owners = new Map(accounts.map(account => [account.id, account.userId]))
  const months = new Map([[currentMonth, { total: 0, byOwner: new Map() }]])
  for (const item of transactions) {
    if (item.status !== 1 || !owners.has(item.accountId) || !isExpense(item)) continue
    const key = item.date.slice(0, 7)
    if (!months.has(key)) months.set(key, { total: 0, byOwner: new Map() })
    const entry = months.get(key)
    entry.total += item.amount
    const owner = owners.get(item.accountId)
    entry.byOwner.set(owner, (entry.byOwner.get(owner) ?? 0) + item.amount)
  }

  const calendar = new Set(months.keys())
  for (let offset = -12; offset <= 12; offset++) calendar.add(monthOffset(currentMonth, offset))
  const keys = [...calendar].sort().reverse()
  const focusMonth = calendar.has(month) ? month : currentMonth
  const focusIndex = keys.indexOf(focusMonth)
  useLayoutEffect(() => {
    selected.current?.scrollIntoView({ block: 'center', behavior: 'instant' })
  }, [focusMonth, focusIndex])

  function row(key) {
    const entry = months.get(key)
    const people = entry ? users.filter(user => entry.byOwner.has(user.id)) : []
    const open = expanded === key && people.length > 0
    return (
      <div className="period-month" key={key} ref={key === focusMonth ? selected : null}>
        <button type="button" aria-current={key === currentMonth ? 'date' : undefined}
          aria-expanded={open} disabled={!people.length}
          onClick={event => {
            setExpanded(open ? null : key)
            if (!open) {
              const panel = event.currentTarget.parentElement
              requestAnimationFrame(() => panel.scrollIntoView({ block: 'nearest' }))
            }
          }}>
          <span>{dateLabel(new Date(key + '-01T12:00:00'), { month: 'long', year: 'numeric' })}</span>
          <b>{entry ? money(entry.total) : '—'}</b>
          {people.length > 0 && <ChevronDown size={16} aria-hidden="true" />}
        </button>
        {open && <div className="period-owners">
          {people.map(user => (
            <button key={user.id} type="button" onClick={() => onDetails(key, user.id)}>
              <span>{user.name}</span>
              <b>{money(entry.byOwner.get(user.id))}</b>
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          ))}
        </div>}
      </div>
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
      {group(english ? 'Upcoming months' : 'Gelecek aylar', keys.filter(key => key > currentMonth))}
      {group(english ? 'This month' : 'Bu ay', [currentMonth])}
      {group(english ? 'Past months' : 'Geçmiş aylar', keys.filter(key => key < currentMonth))}
    </div>
  )
}
