import { useRef } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import './PeriodOverview.css'
import { monthOffset } from '../lib/monthOffset'

export default function PeriodOverview({
  transactions, accounts, users, isExpense, recurringIncome, isOneTimeIncome, currentMonth, month,
  onMonthChange, onDetails, money, dateLabel, language, t,
}) {
  const start = useRef(null)
  const english = language === 'en'
  const owners = new Map(accounts.map(account => [account.id, account.userId]))
  const totals = new Map()
  const byPerson = new Map()
  let income = recurringIncome
  let count = 0
  for (const item of transactions) {
    if (item.status !== 1 || !owners.has(item.accountId)) continue
    if (!isExpense(item)) {
      if (item.date.startsWith(month) && isOneTimeIncome(item)) income += item.amount
      continue
    }
    const key = item.date.slice(0, 7)
    totals.set(key, (totals.get(key) ?? 0) + item.amount)
    if (key === month) {
      const owner = owners.get(item.accountId)
      byPerson.set(owner, (byPerson.get(owner) ?? 0) + item.amount)
      count++
    }
  }

  const previous = monthOffset(month, -1)
  const next = monthOffset(month, 1)
  const total = totals.get(month) ?? 0
  const remaining = (Math.round(income * 100) - Math.round(total * 100)) / 100
  const exceeded = remaining < 0
  const percentage = income > 0 ? Math.abs(remaining) / income : 0
  const percentLabel = new Intl.NumberFormat(english ? 'en' : 'tr', {
    style: 'percent', maximumFractionDigits: 2,
  }).format(percentage)
  const ratioLabel = exceeded ? (english ? 'Shortfall' : 'Açık') : (english ? 'Savings' : 'Tasarruf')
  const change = Math.round(total * 100) - Math.round((totals.get(previous) ?? 0) * 100)
  const people = users.filter(user => byPerson.has(user.id))
  const name = key => dateLabel(new Date(key + '-01T12:00:00'), {
    month: 'long',
    year: key.slice(0, 4) !== month.slice(0, 4) ? 'numeric' : undefined,
  })

  function finishSwipe(event) {
    const origin = start.current
    start.current = null
    if (!origin || event.touches.length) return
    const end = event.changedTouches[0]
    const dx = end.clientX - origin.clientX
    const dy = end.clientY - origin.clientY
    if (Math.abs(dx) >= 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
      onMonthChange(dx < 0 ? next : previous)
    }
  }

  return (
    <section className="period-view"
      onTouchStart={event => { start.current = event.touches.length === 1 ? event.touches[0] : null }}
      onTouchCancel={() => { start.current = null }}
      onTouchEnd={finishSwipe}>
      <nav aria-label={t.periodSummary}>
        {[previous, month, next].map(key => (
          <button key={key} type="button" aria-current={key === month ? 'date' : undefined}
            onClick={() => onMonthChange(key)}>
            <span>
              {key === previous && <ChevronLeft size={15} aria-hidden="true" />}
              {name(key)}
              {key === next && <ChevronRight size={15} aria-hidden="true" />}
            </span>
            <b>{money(totals.get(key) ?? 0)}</b>
          </button>
        ))}
      </nav>

      <div className="period-balance" aria-live="polite" data-exceeded={exceeded}>
        {income > 0 && (
          <div className="period-ring" style={{ '--used': Math.min(percentage, 1) * 100 + '%' }}>
            <div>
              <b>{percentLabel}</b>
              <small>{ratioLabel}</small>
            </div>
          </div>
        )}
        <div className="min-w-0">
          <small>{month > currentMonth ? t.future : name(month)} · {income <= 0
            ? (english ? 'Spending' : 'Harcama')
            : exceeded ? (english ? 'Shortfall' : 'Gelir açığı')
            : (english ? 'Money left' : 'Kalan para')}</small>
          <strong>{money(income > 0 ? Math.abs(remaining) : total)}</strong>
          <small>{income > 0
            ? (english ? 'Total income' : 'Toplam gelir') + ' · ' + money(income)
            : (english ? 'No income recorded' : 'Gelir kaydı yok')}</small>
        </div>
      </div>

      <div className="period-panel">
        <div className="period-line">
          <b>{t.periodTotalSpending}</b><b>{money(total)}</b>
        </div>
        {count > 0 && totals.has(previous) && (
          <div className="period-line period-change">
            <span>{english ? 'Compared with ' + name(previous) : name(previous) + ' ayına göre'}</span>
            <b className={change > 0 ? 'period-increase' : ''}>
              {change === 0 ? (english ? 'No change' : 'Aynı')
                : money(Math.abs(change) / 100) + (change > 0
                  ? (english ? ' more' : ' fazla') : (english ? ' less' : ' az'))}
            </b>
          </div>
        )}
        <div className="period-people">
          {people.map(user => (
            <button key={user.id} type="button" onClick={() => onDetails(user.id)}>
              <small className="block truncate">{user.name}</small>
              <b>{money(byPerson.get(user.id))}</b>
            </button>
          ))}
        </div>
        {people.length > 0 ? (
          <button className="period-details" type="button" onClick={() => onDetails(people[0].id)}>
            {t.transactionDetails} ({count}) <ChevronRight size={18} />
          </button>
        ) : <p>{english ? 'No expenses this month.' : 'Bu ay için gider kaydı yok.'}</p>}
      </div>
      <button className="period-today" type="button" disabled={month === currentMonth}
        onClick={() => onMonthChange(currentMonth)}>
        {month === currentMonth ? (english ? 'Tap a month or swipe sideways' : 'Ay seçmek için dokun veya yana kaydır')
          : (english ? 'Return to this month' : 'Bu aya dön')}
      </button>
    </section>
  )
}
