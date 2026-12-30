import { translations } from '../i18n'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, ChevronDown, Share2, Printer, X, CreditCard, Repeat, Receipt, Wallet, ShoppingBag, Undo2 } from 'lucide-react'
import { installmentSuffix } from '../lib/installmentRefund'
import { monthOffset } from '../lib/monthOffset'
import CashAdjustment from './CashAdjustment'
import './StatementModal.css'

function StatementRow({ item, kind, label, owner, account, description, money, dateLabel, labels, hidden }) {
  const [open, setOpen] = useState(false)
  const sequence = kind === 'installment' && description.match(installmentSuffix)
  const Icon = { installment: CreditCard, subscription: Repeat, fixed: Receipt, debt: Receipt,
    cash: Wallet, income: Wallet, refund: Undo2 }[kind] || ShoppingBag
  const title = sequence ? description.replace(installmentSuffix, '').trim() : description
  const tag = sequence ? sequence[1] + '/' + sequence[2] + labels.installmentSuffix : label
  const income = kind === 'income'
  return (
    <article className="st-row" data-filtered={hidden} data-credit={income || kind === 'refund'}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="st-icon"><Icon size={18} aria-hidden="true" /></span>
        <span>
          <strong>{title || labels.transaction}</strong>
          <small>{[owner?.name, tag].filter(Boolean).join(' · ')}</small>
        </span>
        <b>{income && '+'}{money(item.amount)}</b>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <div className="st-more" data-open={open}>
        {[dateLabel(item.date + 'T12:00:00', { day: 'numeric', month: 'long', year: 'numeric' }), account?.name].filter(Boolean).join(' · ')}
        {sequence && <>
          <div>{labels.monthlyInstallment} {money(item.amount)}</div>
          <div>{labels.purchaseTotal} {money(item.amount * Number(sequence[2]))}</div>
        </>}
      </div>
    </article>
  )
}

export default function StatementModal({
  month, months, onMonth, person, onPerson, report, users, accounts, kindOf, isIncome,
  descriptionOf, money, dateLabel, language, onSave, onShare, onDetails, onClose,
}) {
  const english = language === 'en'
  const labels = english ? translations.statement.en : translations.statement.tr
  const [filter, setFilter] = useState('all')
  const sheet = useRef(null)
  const [year, monthNumber] = month.split('-').map(Number)
  const date = new Date(year, monthNumber - 1, 1)
  const monthName = dateLabel(date, { month: 'long', year: 'numeric' })
  const groups = ['installment', 'subscription', 'fixed', 'other']
  const expenses = []
  const incomes = []
  const distribution = { installment: 0, subscription: 0, fixed: 0, other: 0 }
  let gross = 0
  let refunds = 0
  for (const item of report.transactions) {
    if (isIncome(item)) {
      incomes.push({ item, kind: 'income' })
      continue
    }
    const kind = kindOf(item)
    const group = groups.includes(kind) ? kind : 'other'
    expenses.push({ item, kind, group })
    if (item.amount > 0) {
      distribution[group] += item.amount
      gross += item.amount
    } else {
      refunds -= item.amount
    }
  }
  expenses.sort((a, b) => b.item.amount - a.item.amount)
  const visible = expenses.filter(row => filter === 'all' || row.group === filter)
  const visibleTotal = visible.reduce((sum, row) => sum + row.item.amount, 0)
  const percent = new Intl.NumberFormat(english ? 'en' : 'tr', { style: 'percent', maximumFractionDigits: 1 })
  const difference = report.previousExpenses == null || !expenses.length ? null
    : (Math.round(report.expenses * 100) - Math.round(report.previousExpenses * 100)) / 100
  const savingsRate = report.income > 0 && new Intl.NumberFormat(english ? 'en' : 'tr', {
    style: 'percent', maximumFractionDigits: 2,
  }).format(Math.abs(report.net) / report.income)
  const ownerById = new Map(users.map(user => [user.id, user]))
  const accountById = new Map(accounts.map(account => [account.id, account]))
  const row = ({ item, kind, group }) => {
    const account = accountById.get(item.accountId)
    return <StatementRow key={item.id} item={item} kind={kind} label={labels[kind] || labels.other}
      owner={person == null ? ownerById.get(account?.userId) : null} account={account}
      description={descriptionOf(item.description) || ''} money={money} dateLabel={dateLabel} labels={labels}
      hidden={!!group && filter !== 'all' && filter !== group} />
  }

  useEffect(() => {
    const dialog = sheet.current
    dialog.showModal()
    return () => dialog.close()
  }, [])

  function changePeriod(value) {
    if (!value || value === month) return
    setFilter('all')
    onMonth(value)
    sheet.current.scrollTop = 0
  }

  return createPortal(
    <dialog ref={sheet} id="print-area" className="statement-sheet custom-scrollbar"
      aria-labelledby="statement-title" onCancel={onClose}
      onClick={event => {
        if (event.target !== sheet.current) return
        const bounds = sheet.current.getBoundingClientRect()
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
      }}>
      <header className="st-header">
        <div className="st-line">
          <h2 id="statement-title">{labels.title}</h2>
          <div className="st-actions">
            <button type="button" aria-label={labels.share} onClick={onShare}><Share2 size={18} /></button>
            <button type="button" aria-label={labels.print} onClick={() => window.print()}><Printer size={18} /></button>
            <button type="button" aria-label={labels.close} onClick={onClose}><X size={20} /></button>
          </div>
        </div>
        <nav aria-label={labels.period}>
          {[-1, 0, 1].map(offset => {
            const key = monthOffset(month, offset)
            const name = dateLabel(new Date(year, monthNumber - 1 + offset, 1), { month: 'long' })
            if (offset === 0) return (
              <label key="month">
                {monthName}<ChevronDown size={15} />
                <select aria-label={labels.selectMonth} value={month} onChange={event => changePeriod(event.target.value)}>
                  {months.map(value => (
                    <option key={value} value={value}>
                      {dateLabel(value + '-01T12:00:00', { month: 'long', year: 'numeric' })}
                    </option>
                  ))}
                </select>
              </label>
            )
            return <button type="button" key={offset} onClick={() => changePeriod(key)}>
              {offset < 0 && <ChevronLeft size={15} />}{name}{offset > 0 && <ChevronRight size={15} />}
            </button>
          })}
        </nav>
        <div className="st-people">
          {[{ id: null, name: labels.all }, ...users].map(user => (
            <button type="button" key={user.id ?? 'all'} aria-pressed={person === user.id}
              onClick={() => {
                setFilter('all')
                onPerson(user.id)
                sheet.current.scrollTop = 0
              }}>{user.name}</button>
          ))}
        </div>
      </header>
      <div className="st-print">AIEkonomi · {monthName} · {ownerById.get(person)?.name || labels.all}</div>
      <div className="st-body" key={[month, person].join(':')}>
        <section className="st-summary" aria-live="polite">
          <small>{report.income <= 0 ? labels.net : report.net < 0
            ? (english ? 'Shortfall' : 'Gelir açığı') : (english ? 'Money left' : 'Kalan para')}</small>
          <strong data-negative={report.net < 0}>{money(report.net)}</strong>
          {savingsRate && <small>{english
            ? (report.net < 0 ? 'Shortfall' : 'Savings') + ' · ' + savingsRate + ' of income'
            : (report.net < 0 ? 'Açık' : 'Tasarruf') + ' oranı · ' + savingsRate}</small>}
          <div className="st-pair">
            <div><small>{labels.income}</small><b>{money(report.income)}</b></div>
            <div><small>{labels.expenses}</small><b>{money(report.expenses)}</b></div>
          </div>
          {difference !== null && <small className="block mt-3">
            {english ? 'Spending vs. previous month' : 'Önceki aya göre harcama'} · <b data-negative={difference > 0}>
              {difference === 0 ? (english ? 'Unchanged' : 'Aynı')
                : money(Math.abs(difference)) + (difference > 0
                  ? (english ? ' more' : ' fazla') : (english ? ' less' : ' az'))}
            </b>
          </small>}
        </section>
        {gross > 0 && <section className="st-chart">
          <div className="st-line">
            <b>{refunds ? labels.beforeRefunds : labels.breakdown}</b>
            {report.income > 0 && <span>{labels.ratio} {percent.format(report.expenses / report.income)}</span>}
          </div>
          <div className="st-bar" aria-hidden="true">
            {groups.map(group => distribution[group] > 0 &&
              <i key={group} data-group={group} style={{ flexGrow: distribution[group] / gross * 100 }} />)}
          </div>
          <div className="st-legend">
            {groups.map(group => distribution[group] > 0 &&
              <span key={group} data-group={group}>{labels[group]} {percent.format(distribution[group] / gross)}</span>)}
          </div>
        </section>}
        {refunds > 0 && <div className="st-line"><span>{labels.refunds}</span><b>{money(refunds)}</b></div>}
        {users.length > 0 && <CashAdjustment users={users} filter={person} report={report}
          money={money} onSave={onSave} onShowDetails={onDetails} english={english} />}
        <section>
          <div className="st-line">
            <h3>{labels.spending}</h3>
            <small className="st-count">{visible.length} {labels.items} · {money(visibleTotal)}</small>
          </div>
          <div className="st-filters">
            {['all', ...groups].map(group =>
              <button key={group} type="button" aria-pressed={filter === group}
                onClick={() => setFilter(group)}>{labels[group]}</button>)}
          </div>
          {expenses.map(row)}
          {!visible.length && <p className="st-empty">{labels.empty}</p>}
        </section>
        {incomes.length > 0 && <section><h3>{labels.incomes}</h3>{incomes.map(row)}</section>}
        {report.userBreakdown.length > 0 && <details className="st-users">
          <summary>{labels.byPerson}</summary>
          {report.userBreakdown.map(({ user, total }) =>
            <div className="st-line" key={user.id}><span>{user.name}</span><b>{money(total)}</b></div>)}
          <div className="st-line"><span>{labels.scheduled}</span><b>{money(report.recurringExpenses)}</b></div>
        </details>}
        <div className="st-print">{labels.total} {money(report.expenses)}</div>
      </div>
    </dialog>, document.body
  )
}
