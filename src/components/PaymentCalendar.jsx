import { useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { paymentCalendarTranslations } from '../i18n'
import { getPaymentLogo } from '../lib/paymentLogos'
import './PaymentCalendar.css'

/* global __PAYMENT_LOGOS__ */
const logoSources = __PAYMENT_LOGOS__

function PaymentLogo({ src, count = 1 }) {
  const size = count > 2 ? 'size-3' : count > 1 ? 'size-4' : 'size-6'
  return src && <img src={logoSources[src] ?? src} decoding="sync" alt="" className={`${size} shrink-0 rounded-sm object-contain`} />
}

export default function PaymentCalendar({ today, getMonthPayments, upcoming, plans, accounts, language, money, canManage, onBack, onManage, onAdd, onEdit, onDeactivate }) {
  const [month, setMonth] = useState(today.slice(0, 7))
  const [direction, setDirection] = useState('')
  const [selectedDay, setSelectedDay] = useState('')
  const [selectedPayment, setSelectedPayment] = useState('')
  const [pendingPlan, setPendingPlan] = useState(null)
  const [error, setError] = useState('')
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
  }

  function selectDay(date, paymentId = '') {
    const targetMonth = date.slice(0, 7)
    if (targetMonth !== month) setDirection(targetMonth < month ? 'previous' : 'next')
    setMonth(targetMonth)
    setSelectedDay(date)
    setSelectedPayment(paymentId)
    setError('')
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
        <PaymentLogo src={getPaymentLogo(payment.description)} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm font-bold">{payment.description}</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400">{dateLabel(payment.date)}</span>
        </span>
        <span className="max-w-[45%] break-words text-end text-sm font-bold tabular-nums">{money(payment.amount)}</span>
      </button>
    )
  }

  return (
    <main className="min-h-dvh overflow-x-clip bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-white">
      <div className="mx-auto max-w-lg px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))]">
        <header className="flex items-center justify-between gap-2">
          <button type="button" onClick={onBack} className={control} aria-label={copy.back}><ArrowLeft size={22} /></button>
          <h1 className="text-center text-lg font-black">{copy.title}</h1>
          <button type="button" onClick={() => onAdd()} className={`${control} bg-indigo-600 text-white hover:bg-indigo-700 dark:hover:bg-indigo-700`} aria-label={copy.add}><Plus size={22} /></button>
        </header>
        <div className="mt-2 flex justify-center">
          <button type="button" onClick={onManage} className="min-h-11 rounded-xl px-4 text-sm font-bold text-indigo-700 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-500 dark:text-indigo-300 dark:hover:bg-indigo-950">{copy.managePlans}</button>
        </div>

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
                const logos = [...new Set(due.map(payment => getPaymentLogo(payment.description)).filter(Boolean))]
                const otherPayments = due.length - logos.length
                return (
                  <button type="button" key={index} onClick={() => selectDay(date, due.length === 1 ? due[0].id : '')}
                    aria-label={`${dateLabel(date)}, ${due.length} ${copy.payment}`} aria-pressed={date === selectedDay} aria-current={date === today ? 'date' : undefined}
                    className={`relative grid min-h-11 min-w-0 place-items-center rounded-lg text-xs font-bold focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-indigo-500 ${date === selectedDay ? 'bg-indigo-100 dark:bg-indigo-900' : 'hover:bg-slate-100 dark:hover:bg-slate-800'} ${date === today ? 'text-indigo-700 dark:text-indigo-300' : ''}`}>
                    {logos.length ? <>
                      <span className={`${logos.length > 2 ? 'grid grid-cols-3 justify-items-center' : 'flex justify-center'} py-2`}>
                        {logos.map(src => <PaymentLogo key={src} src={src} count={logos.length} />)}
                      </span>
                      <span className="absolute bottom-0.5 right-0.5 rounded bg-white px-0.5 text-[9px] leading-3 dark:bg-slate-900">{day}</span>
                    </> : day}
                    {otherPayments > 0 && <span aria-hidden="true" className="absolute left-0 top-0 rounded bg-indigo-600 px-0.5 text-[8px] leading-3 text-white">{logos.length ? `+${otherPayments}` : otherPayments}</span>}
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
              {dayOfMonth <= 28 && <button type="button" onClick={() => onAdd(dayOfMonth)} className={control} aria-label={copy.addForDay}><Plus size={19} /></button>}
            </div>
            {selectedPayments.length ? selectedPayments.map(payment => paymentRow(payment, () => {
              setSelectedPayment(payment.id)
              setError('')
            })) : <p className="px-2 text-sm text-slate-500 dark:text-slate-400">{copy.emptyDay}</p>}
            {focused && (
              <div className="mt-2 space-y-2 border-t border-slate-200 p-2 pt-3 text-sm dark:border-slate-700">
                <p className="break-words font-bold">{focused.description}</p>
                <p className="text-slate-600 dark:text-slate-300">{accounts.find(account => account.id === focused.accountId)?.name || copy.missingAccount} · {focused.recorded ? copy.recorded : copy.scheduled}</p>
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
