import { useEffect, useRef, useState } from 'react'
import { refundSchedule } from '../../lib/installmentRefund'

export default function InstallmentRefundModal({ purchase, today, copy, money, dateLabel, onSave, onClose }) {
  const dialog = useRef(null)
  const submitting = useRef(false)
  const attempt = useRef(null)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today)
  const [mode, setMode] = useState('single')
  const [count, setCount] = useState('2')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const normalized = amount.trim().replace(',', '.')
  const validAmount = /^\d+(?:\.\d{1,2})?$/.test(normalized)
  const installmentCount = mode === 'single' ? 1 : Number(count)
  const schedule = validAmount && (mode === 'single' || installmentCount >= 2)
    ? refundSchedule(normalized, date, installmentCount)
    : []
  const exceedsRemaining = validAmount && Math.round(Number(normalized) * 100) > purchase.remainingCents

  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])

  const submit = async event => {
    event.preventDefault()
    if (submitting.current || !schedule.length || exceedsRemaining) return
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      const signature = JSON.stringify(schedule)
      if (attempt.current?.signature !== signature) {
        attempt.current = { signature, id: crypto.randomUUID() }
      }
      await onSave(purchase, schedule, attempt.current.id)
      onClose()
    } catch {
      setError(copy.error)
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  const field = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900'
  return (
    <dialog ref={dialog} aria-labelledby="refund-title" onCancel={event => {
      event.preventDefault()
      if (!submitting.current) onClose()
    }} className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md touch-pan-y overflow-x-hidden overflow-y-auto overscroll-none rounded-3xl bg-white p-5 text-slate-900 shadow-xl backdrop:touch-none backdrop:bg-slate-950/60 dark:bg-slate-800 dark:text-white">
      <h2 id="refund-title" className="text-xl font-black">{copy.add}</h2>
      <p className="mb-4 mt-1 text-sm text-slate-500 dark:text-slate-300">{purchase.name} · {purchase.accountName}</p>
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={saving} className="space-y-4">
          <label className="block space-y-1 text-sm font-semibold">
            <span>{copy.method}</span>
            <select className={field} value={mode} onChange={event => setMode(event.target.value)}>
              <option value="single">{copy.single}</option>
              <option value="installments">{copy.installments}</option>
            </select>
          </label>
          <label className="block space-y-1 text-sm font-semibold">
            <span>{copy.amount}</span>
            <input className={field} inputMode="decimal" required value={amount} onChange={event => setAmount(event.target.value)} />
            <small className="block font-normal text-slate-500 dark:text-slate-300">
              {copy.available} · {money(purchase.remainingCents / 100)}
            </small>
          </label>
          <div className="grid grid-cols-1 gap-3">
            <label className="min-w-0 space-y-1 text-sm font-semibold">
              <span>{mode === 'single' ? copy.date : copy.firstDate}</span>
              <span className={`${field} block min-w-0 overflow-hidden focus-within:ring-2 focus-within:ring-indigo-500`}>
                <input
                  className="block h-5 w-full min-w-0 max-w-full appearance-none rounded-none bg-transparent p-0 leading-5 outline-none [&::-webkit-date-and-time-value]:min-w-0 [&::-webkit-date-and-time-value]:text-left"
                  type="date"
                  required
                  value={date}
                  onChange={event => setDate(event.target.value)}
                />
              </span>
            </label>
            {mode === 'installments' && <label className="min-w-0 space-y-1 text-sm font-semibold">
              <span>{copy.count}</span>
              <input className={field} type="number" min="2" max="120" required value={count} onChange={event => setCount(event.target.value)} />
            </label>}
          </div>
        </fieldset>
        {exceedsRemaining && <p role="alert" className="text-sm text-red-600 dark:text-red-300">
          {copy.exceeds}
        </p>}
        {schedule.length > 0 && !exceedsRemaining && <ul aria-label={copy.schedule} className="max-h-36 space-y-1 overflow-x-hidden overflow-y-auto rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-900">
          {schedule.map(row => <li key={row.date} className="flex justify-between gap-3">
            <span>{dateLabel(row.date, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
            <strong>{money(row.amount)}</strong>
          </li>)}
        </ul>}
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-300">{error}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" disabled={saving} onClick={onClose} className="rounded-xl px-3 py-2 text-sm font-bold">{copy.cancel}</button>
          <button type="submit" disabled={saving || !schedule.length || exceedsRemaining} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {saving ? copy.saving : copy.save}
          </button>
        </div>
      </form>
    </dialog>
  )
}
