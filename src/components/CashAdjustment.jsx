import { useState } from 'react'
import { cashPreview } from '../lib/cashAdjustment'

export default function CashAdjustment({ users, filter, report, money, onSave, onShowDetails, english }) {
  const tr = (turkish, en) => english ? en : turkish
  const [owner, setOwner] = useState(filter ?? (users.find(u => u.name.toLowerCase() === 'ortak') || users[0]).id)
  const [remaining, setRemaining] = useState(false)
  const [raw, setRaw] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const entries = report.transactions.filter(t => t.type === 'cash')
  const total = entries.reduce((sum, t) => sum + t.amount, 0)
  const previous = entries.find(t => t.accountId === 'cash:' + owner)?.amount || 0
  const preview = cashPreview(raw, remaining, report.net, previous)
  const format = value => money(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const reset = () => { setRaw(''); setMessage('') }
  const save = async amount => {
    setBusy(true)
    try {
      await onSave(owner, amount)
      setRaw('')
      setMessage(amount ? tr('Kaydedildi.', 'Saved.') : tr('Nakit gider kaldırıldı.', 'Cash expense removed.'))
    } catch {
      setMessage(tr('Kaydedilemedi. Tekrar dene.', 'Could not save. Try again.'))
    } finally {
      setBusy(false)
    }
  }
  const labels = [tr('Nakit gider', 'Cash expense'), tr('Elimde kalan', 'Remaining balance')]
  return (
    <section className="mb-5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/40 p-3 text-xs text-slate-700 dark:text-slate-200">
      <div className="flex justify-between gap-2 font-bold">
        <span>{tr('Toplam nakit gider', 'Total cash expenses')}</span><span>{format(total)}</span>
      </div>
      <div className="flex justify-between gap-2 mt-2 font-bold">
        <span>{tr('Net birikim', 'Net savings')}{report.income > 0 && ' (' + (100 * report.net / report.income).toLocaleString(english ? 'en' : 'tr', { maximumFractionDigits: 1 }) + '%)'}</span>
        <span>{format(report.net)}</span>
      </div>
      <fieldset disabled={busy} className="mt-3 space-y-3 print:hidden min-w-0">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-indigo-100 dark:bg-slate-900 p-1">
          {labels.map((label, i) => <button type="button" key={label} aria-pressed={remaining === Boolean(i)}
            className={'rounded-lg py-2 font-bold ' + (remaining === Boolean(i) ? 'bg-white shadow-sm text-indigo-700' : '')}
            onClick={() => { setRemaining(Boolean(i)); reset() }}>{label}</button>)}
        </div>
        {!remaining && <div className="flex items-center justify-between gap-2">
          {filter === null && <select aria-label={tr('Gider sahibi', 'Expense owner')} value={owner}
            onChange={e => { setOwner(e.target.value); reset() }}
            className="max-w-[48%] rounded-lg p-2 bg-white dark:bg-slate-800">
            {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>}
          <span>{tr('Kayıtlı nakit gider', 'Saved cash expense')} · {format(previous)}</span>
        </div>}
        <p className="leading-relaxed">{remaining
          ? (filter === null ? tr('Ailenin bu aydan kalan toplamını gir. Fark, Nakit gider sekmesinde seçtiğin kişiye yazılır.', 'Enter the household balance for this month. The difference goes to the person selected under Cash expense.') : tr('Bu ayki gelirinden kalan tutarı gir.', 'Enter what remains of this month’s income.')) + ' ' + tr('Önceki birikimleri dahil etme.', 'Exclude prior savings.')
          : tr('Seçilen kişinin bu ayki toplam nakit giderini gir. Yeni tutar eskisinin yerini alır.', 'Enter this person’s monthly cash total. It replaces the previous amount.')}</p>
        <div className="flex gap-2">
          <input aria-label={labels[Number(remaining)]} inputMode="decimal" placeholder="0,00" value={raw}
            onChange={e => { setRaw(e.target.value); setMessage('') }}
            className="min-w-0 flex-1 rounded-xl p-3 bg-white dark:bg-slate-800 text-base" />
          <button type="button" disabled={!preview || preview.cash === previous} onClick={() => save(preview.cash)}
            className="rounded-xl bg-indigo-600 px-4 font-bold text-white disabled:opacity-40">{tr('Kaydet', 'Save')}</button>
        </div>
        <div role="status">
          {message || (raw && (preview
            ? labels[0] + ' ' + format(preview.cash) + ' · ' + labels[1] + ' ' + format(preview.net)
            : remaining ? tr('Geçerli bir tutar gir. En fazla ', 'Enter a valid balance up to ') + format(report.net + previous) : tr('Sıfır veya pozitif bir tutar gir.', 'Enter zero or a positive amount.')))}
        </div>
        {!remaining && previous > 0 && <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" className="font-bold text-indigo-700 dark:text-indigo-300"
            onClick={() => onShowDetails(owner)}>{tr('İşlem detaylarında gör', 'View transaction details')} →</button>
          <button type="button" className="font-bold text-red-600 dark:text-red-400"
          onClick={() => { if (window.confirm(tr('Seçilen kişinin bu ayki nakit gideri kaldırılsın mı?', 'Remove this monthly cash expense?'))) save(0) }}>
          {tr('Nakit gideri kaldır', 'Remove cash expense')}</button>
        </div>}
      </fieldset>
    </section>
  )
}
