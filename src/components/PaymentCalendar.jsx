import { useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, CreditCard, Plus, Receipt, Repeat, Wallet } from 'lucide-react'
import { paymentCalendarTranslations } from '../i18n'
import './PaymentCalendar.css'

const serviceMarks = [
  [/netflix/i, 'N', 'bg-neutral-950 text-red-500'],
  [/spotify/i, '≋', 'bg-green-500 text-black'],
  [/figma/i, 'F', 'bg-neutral-950 text-orange-300'],
  [/dropbox/i, '◆', 'bg-blue-600 text-white'],
  [/notion/i, 'N', 'bg-white text-black ring-1 ring-inset ring-slate-300'],
  [/google one/i, '1', 'bg-white text-blue-600 ring-1 ring-inset ring-slate-200'],
  [/you\s?tube/i, '▶', 'bg-red-600 text-white'],
  [/\bapple\b|icloud/i, '●', 'bg-slate-900 text-white'],
  [/disney/i, 'D+', 'bg-blue-950 text-white'],
  [/\bamazon\b|prime video/i, 'a', 'bg-sky-700 text-white'],
  [/chat\s?gpt|open\s?ai/i, '✳', 'bg-teal-800 text-white']
]

const getServiceMark = payment => serviceMarks.find(([pattern]) => pattern.test(payment.description))

function PaymentIcon({ payment, compact = false }) {
  const mark = getServiceMark(payment)
  const Icon = payment.type === 'debt' ? CreditCard
    : payment.type === 'fixed' || payment.type === 'cash' ? Wallet
      : payment.planId ? Repeat : Receipt
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-md font-black ${compact ? 'size-4 text-[9px]' : 'size-6 text-sm'} ${mark?.[2] || 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'}`}>
      {mark ? mark[1] : <Icon size={compact ? 10 : 14} />}
    </span>
  )
}

export default function PaymentCalendar({ today, getMonthPayments, upcoming, plans, accounts, language, money, canManage, canRemoveExpense, onBack, onAdd, onAddExpense, onEdit, onDeactivate, onRemoveExpense }) {
  const [month, setMonth] = useState(today.slice(0, 7))
  const [direction, setDirection] = useState('')
  const [selectedDay, setSelectedDay] = useState('')
  const [selectedPayment, setSelectedPayment] = useState('')
  const [pendingPlan, setPendingPlan] = useState(null)
  const [error, setError] = useState('')
  const [addDate, setAddDate] = useState(null)
  const details = useRef(null)
  const english = language === 'en'
  const copy = paymentCalendarTranslations[english ? 'en' : 'tr']
  const locale = english ? 'en-US' : 'tr-TR'
  const [year, monthNumber] = month.split('-').map(Number)
  const first = new Date(year, monthNumber - 1, 1)
  const offset = (first.getDay() + 6) % 7
  const dayCount = new Date(year, monthNumber, 0).getDate()
  const cellCount = Math.ceil((offset + dayCount) / 7) * 7
  const monthLabel = first.toLocaleDateString(locale, { month: 'long', year: 'numeric' })
  const dateLabel = (key) => new Date(`${key}T12:00:00`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
  const payments = getMonthPayments(month)
  const byDay = new Map()
  for (const payment of payments) {
    if (!byDay.has(payment.date)) byDay.set(payment.date, [])
    byDay.get(payment.date).push(payment)
  }
  const sum = (items) => items.reduce((total, payment) => total + Number(payment.amount), 0)
  const selectedPayments = byDay.get(selectedDay) || []
  const dayOfMonth = Number(selectedDay.slice(-2))
  const focused = selectedPayments.find(payment => payment.id === selectedPayment)
  const plan = focused && plans.find(item => String(item.id) === focused.planId && item.status !== 0 && item.status !== '0')
  const manageable = plan && canManage(plan)
  const control = 'grid size-11 shrink-0 place-items-center rounded-xl hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-indigo-950'

  function moveMonth(delta) {
    const target = new Date(year, monthNumber - 1 + delta, 1)
    setMonth(`${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}`)
    setDirection(delta < 0 ? 'previous' : 'next')
    setSelectedDay('')
    setSelectedPayment('')
    setError('')
    setAddDate(null)
  }

  function selectDay(date, paymentId = '') {
    const targetMonth = date.slice(0, 7)
    if (targetMonth !== month) setDirection(targetMonth < month ? 'previous' : 'next')
    setMonth(targetMonth)
    setSelectedDay(date)
    setSelectedPayment(paymentId)
    setError('')
    setAddDate(null)
    requestAnimationFrame(() => details.current?.scrollIntoView({ block: 'nearest' }))
  }

  async function deactivate() {
    if (!manageable || pendingPlan) return
    const confirmed = window.confirm(copy.confirmDeactivate)
    if (!confirmed) return
    setPendingPlan(plan.id)
    setError('')
    try {
      if (!(await onDeactivate(plan.id))) setError(copy.deactivateError)
    } catch {
      setError(copy.deactivateError)
    } finally {
      setPendingPlan(null)
    }
  }

  function paymentRow(payment, open) {
    return (
      <button key={payment.id} type="button" onClick={open} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 py-2 text-start hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:hover:bg-indigo-950">
        <PaymentIcon payment={payment} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-bold">{payment.description}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">{dateLabel(payment.date)}</span>
        </span>
        <span className="max-w-[45%] break-words text-end text-sm font-bold tabular-nums">{money(payment.amount)}</span>
      </button>
    )
  }

  return (
    <main className="min-h-dvh bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-white">
      <div className="mx-auto max-w-lg px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))]">
        <header className="flex items-center justify-between gap-2">
          <button type="button" onClick={onBack} className={control} aria-label={copy.back}><ArrowLeft size={22} /></button>
          <h1 className="text-center text-lg font-black">{copy.title}</h1>
          <button type="button" onClick={() => setAddDate(addDate === '' ? null : '')} className={`${control} bg-indigo-600 text-white hover:bg-indigo-700 dark:hover:bg-indigo-700`} aria-label={copy.add} aria-expanded={addDate === ''}><Plus size={22} /></button>
        </header>

        {addDate === '' && (
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => { setAddDate(null); onAddExpense(month === today.slice(0, 7) ? today : `${month}-01`) }} className="min-h-11 rounded-xl bg-indigo-100 px-3 text-sm font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">{copy.addExpense}</button>
            <button type="button" onClick={() => { setAddDate(null); onAdd() }} className="min-h-11 rounded-xl bg-slate-100 px-3 text-sm font-bold dark:bg-slate-800">{copy.addPlan}</button>
          </div>
        )}

        <section aria-live="polite" className="my-6 text-center">
          <p className="break-words text-3xl font-black tracking-tight tabular-nums sm:text-4xl">{money(sum(payments))}</p>
          <p className="mt-1 text-sm font-medium capitalize text-slate-500 dark:text-slate-400">{monthLabel} · {copy.monthlyTotal}</p>
          <p className="mt-2 text-sm font-bold text-indigo-700 dark:text-indigo-300">{copy.remaining} · {money(sum(payments.filter(payment => !payment.recorded)))}</p>
        </section>

        <section className="payment-calendar-book relative mt-9">
          <div aria-hidden="true" className="absolute inset-x-0.5 -bottom-1 top-2 rounded-2xl border border-slate-200 bg-white shadow-md dark:border-slate-700 dark:bg-slate-800" />
          <div key={month} data-direction={direction} className={`${direction ? 'payment-calendar-page' : ''} relative rounded-2xl border border-slate-200 bg-white px-2 pb-3 pt-4 shadow-sm dark:border-slate-700 dark:bg-slate-900 sm:px-4`}>
            <div className="flex items-center justify-between gap-2 pl-2">
              <h2 className="capitalize text-sm font-black sm:text-base">{monthLabel}</h2>
              <div className="flex">
                <button type="button" className={control} onClick={() => moveMonth(-1)} aria-label={copy.previousMonth}><ChevronLeft size={19} /></button>
                <button type="button" className={control} onClick={() => moveMonth(1)} aria-label={copy.nextMonth}><ChevronRight size={19} /></button>
              </div>
            </div>
            <div className="grid grid-cols-7 text-center">
              {Array.from({ length: 7 }, (_, index) => new Date(2024, 0, index + 1).toLocaleDateString(locale, { weekday: 'short' })).map(day => (
                <span key={day} className="pb-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">{day}</span>
              ))}
              {Array.from({ length: cellCount }, (_, index) => {
                const day = index - offset + 1
                if (day < 1 || day > dayCount) {
                  return <span key={index} aria-hidden="true" className="grid place-items-center text-xs text-slate-400 dark:text-slate-600">{new Date(year, monthNumber - 1, day).getDate()}</span>
                }
                const date = `${month}-${String(day).padStart(2, '0')}`
                const due = byDay.get(date) || []
                const icons = [...due.filter(getServiceMark), ...due.filter(payment => !getServiceMark(payment))].slice(0, 2)
                return (
                  <button type="button" key={index} onClick={() => selectDay(date, due.length === 1 ? due[0].id : '')}
                    aria-label={`${dateLabel(date)}, ${due.length} ${copy.payment}`} aria-pressed={date === selectedDay} aria-current={date === today ? 'date' : undefined}
                    className={`relative grid min-h-11 min-w-0 place-items-center rounded-lg text-xs font-bold focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-indigo-500 ${date === selectedDay ? 'bg-indigo-100 dark:bg-indigo-900' : 'hover:bg-slate-100 dark:hover:bg-slate-800'} ${date === today ? 'text-indigo-700 dark:text-indigo-300' : ''}`}>
                    {due.length ? <>
                      <span className="flex max-w-full items-center justify-center">
                        {icons.map(payment => <PaymentIcon key={payment.id} payment={payment} compact={icons.length > 1} />)}
                      </span>
                      <span className="absolute bottom-0.5 right-0.5 rounded bg-white px-0.5 text-[9px] leading-3 dark:bg-slate-900">{day}</span>
                      {due.length > 2 && <span className="absolute left-0 top-0 rounded bg-indigo-600 px-0.5 text-[8px] leading-3 text-white">+{due.length - 2}</span>}
                    </> : day}
                  </button>
                )
              })}
            </div>
          </div>
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-3 -top-3 flex justify-around sm:inset-x-6">
            {Array.from({ length: 12 }, (_, index) => <span className="payment-calendar-ring" key={index} />)}
          </div>
        </section>

        {selectedDay && (
          <section ref={details} className="mt-6 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <h2 className="px-2 text-sm font-black capitalize">{dateLabel(selectedDay)}</h2>
              <button type="button" onClick={() => setAddDate(addDate === selectedDay ? null : selectedDay)} className={control} aria-label={copy.addForDay} aria-expanded={addDate === selectedDay}><Plus size={19} /></button>
            </div>
            {addDate === selectedDay && (
              <div className="mb-2 flex flex-wrap gap-2 px-2">
                <button type="button" onClick={() => { setAddDate(null); onAddExpense(selectedDay) }} className="min-h-11 rounded-xl bg-indigo-100 px-3 text-sm font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">{copy.addExpense}</button>
                {dayOfMonth <= 28 && <button type="button" onClick={() => { setAddDate(null); onAdd(dayOfMonth) }} className="min-h-11 rounded-xl bg-slate-100 px-3 text-sm font-bold dark:bg-slate-800">{copy.addPlan}</button>}
              </div>
            )}
            {selectedPayments.length ? selectedPayments.map(payment => paymentRow(payment, () => {
              setSelectedPayment(payment.id)
              setError('')
            })) : <p className="px-2 text-sm text-slate-500 dark:text-slate-400">{copy.emptyDay}</p>}
            {focused && (
              <div className="mt-2 space-y-2 border-t border-slate-200 p-2 pt-3 text-sm dark:border-slate-700">
                <p className="break-words font-bold">{focused.description}</p>
                <p className="text-slate-600 dark:text-slate-300">{accounts.find(account => account.id === focused.accountId)?.name || copy.missingAccount} · {focused.recorded ? copy.recorded : copy.scheduled}</p>
                {focused.recorded && canRemoveExpense(focused) && (
                  <button type="button" onClick={() => onRemoveExpense(focused.id)} className="min-h-11 rounded-xl bg-rose-50 px-3 font-bold text-rose-700 dark:bg-rose-950 dark:text-rose-200">{copy.removeExpense}</button>
                )}
                {manageable && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => onEdit(plan)} className="min-h-11 rounded-xl bg-indigo-100 px-3 font-bold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">{copy.editPlan}</button>
                    <button type="button" disabled={pendingPlan !== null} onClick={deactivate} className="min-h-11 rounded-xl bg-rose-50 px-3 font-bold text-rose-700 disabled:opacity-50 dark:bg-rose-950 dark:text-rose-200">{copy.deactivate}</button>
                  </div>
                )}
              </div>
            )}
            {error && <p role="alert" className="p-2 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
          </section>
        )}

        <section className="mt-7">
          <h2 className="mb-2 font-black">{copy.upcoming}</h2>
          {upcoming.length ? upcoming.map(payment => paymentRow(payment, () => selectDay(payment.date, payment.id))) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">{copy.emptyUpcoming}</p>
          )}
        </section>
      </div>
    </main>
  )
}
