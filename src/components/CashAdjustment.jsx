import { ChevronRight, Coins, Wallet } from 'lucide-react'
import { useRef, useState } from 'react'
import { cashPreview } from '../lib/cashAdjustment'

export default function CashAdjustment({ users, filter, report, money, onSave, onShowDetails, english }) {
  const tr = (turkish, en) => english ? en : turkish
  const [owner, setOwner] = useState(filter ?? (users.find(u => u.name.toLowerCase() === 'ortak') || users[0]).id)
  const [mode, setMode] = useState(null)
  const remaining = mode === 'remaining'
  const [raw, setRaw] = useState('')
  const [description, setDescription] = useState('')
  const [editingId, setEditingId] = useState(null)
  const pendingToken = useRef(null)
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const entries = report.transactions.filter(t => t.type === 'cash')
  const total = entries.reduce((sum, t) => sum + t.amount, 0)
  const personal = entries.filter(t => t.accountId === 'cash:' + owner)
  // Legacy monthly totals also serve as the editable remaining-balance adjustment.
  const adjustment = personal.find(t => /^\d{4}-\d{2}$/.test(t.id.split(':')[2]))
  const editing = personal.find(t => t.id === editingId)
  const previous = (remaining ? adjustment : editing)?.amount || 0
  const preview = cashPreview(raw, remaining, report.net, previous)
  const format = value => money(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const reset = () => { setRaw(''); setDescription(''); setEditingId(null); setMessage(''); pendingToken.current=null }
  const save = async (amount, entry = remaining ? adjustment : editing) => {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    try {
      pendingToken.current ??= crypto.randomUUID()
      await onSave(owner, amount, remaining || amount === 0 ? entry?.description || 'Nakit gider' : description,
        {entry, adjustment:remaining, token:pendingToken.current})
      reset()
      setMessage(amount ? tr('Kaydedildi.', 'Saved.') : tr('Nakit gider kaldırıldı.', 'Cash expense removed.'))
    } catch {
      setMessage(tr('Kaydedilemedi. Tekrar dene.', 'Could not save. Try again.'))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }
  const labels = [tr('Nakit gideri', 'Cash expense'), tr('Elimde kalan', 'Remaining balance')]
  return (
    <section className="st-cash space-y-3 print:hidden">
      <div className="grid grid-cols-2 gap-2">
        {[
          { key: 'expense', label: labels[0], Icon: Wallet },
          { key: 'remaining', label: labels[1], Icon: Coins },
        ].map(({ key, label, Icon }) => (
          <button type="button" key={key} aria-expanded={mode === key} disabled={busy}
            className={`flex min-w-0 items-center gap-2 rounded-2xl border px-2.5 py-3 text-left text-xs font-bold shadow-sm sm:gap-3 sm:px-4 sm:text-sm ${
              mode === key ? 'border-indigo-400 bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
                : 'border-indigo-100 bg-white text-slate-950 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
            }`}
            onClick={() => { setMode(mode === key ? null : key); reset() }}>
            <Icon size={19} aria-hidden="true" className="shrink-0" />
            <span className="min-w-0 flex-1">{label}</span>
            <ChevronRight size={15} aria-hidden="true" className={`shrink-0 ${mode === key ? 'rotate-90' : ''}`} />
          </button>
        ))}
      </div>
      {mode && (
        <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-2xl bg-indigo-50/70 p-3 text-xs text-slate-700 dark:bg-indigo-950/40 dark:text-slate-200">
          <div className="flex justify-between gap-2 font-bold">
            <span>{tr('Toplam nakit gider', 'Total cash expenses')}</span><span>{format(total)}</span>
          </div>
          <div className="flex justify-between gap-2 font-bold">
            <span>{tr('Net birikim', 'Net savings')}{report.income > 0 && ' (' + (100 * report.net / report.income).toLocaleString(english ? 'en' : 'tr', { maximumFractionDigits: 1 }) + '%)'}</span>
            <span>{format(report.net)}</span>
          </div>
          {!remaining && <div className="flex items-center justify-between gap-2">
            {filter === null && <select aria-label={tr('Gider sahibi', 'Expense owner')} value={owner}
              onChange={e => { setOwner(e.target.value); reset() }}
              className="max-w-[48%] rounded-lg p-2 bg-white dark:bg-slate-800">
              {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>}
            <span>{tr('Kayıtlı nakit gider', 'Saved cash expenses')} · {format(personal.reduce((sum,t)=>sum+t.amount,0))}</span>
          </div>}
          <p className="leading-relaxed">{remaining
            ? (filter === null ? tr('Ailenin bu aydan kalan toplamını gir. Fark, Nakit gider sekmesinde seçtiğin kişiye yazılır.', 'Enter the household balance for this month. The difference goes to the person selected under Cash expense.') : tr('Bu ayki gelirinden kalan tutarı gir.', 'Enter what remains of this month’s income.')) + ' ' + tr('Önceki birikimleri dahil etme.', 'Exclude prior savings.')
            : editing ? tr('Seçili gideri düzenle.', 'Edit the selected expense.') : tr('Her harcamayı ayrı bir gider olarak ekleyebilirsin.', 'Add each purchase as a separate expense.')}</p>
          {!remaining && <input aria-label={tr('Açıklama', 'Description')} placeholder={tr('Açıklama (isteğe bağlı)', 'Description (optional)')}
            value={description} maxLength={160} onChange={e=>setDescription(e.target.value)}
            className="w-full rounded-xl p-3 bg-white dark:bg-slate-800 text-base" />}
          <div className="flex gap-2">
            <input aria-label={labels[Number(remaining)]} inputMode="decimal" placeholder="0,00" value={raw}
              onChange={e => { setRaw(e.target.value); setMessage('') }}
              className="min-w-0 flex-1 rounded-xl p-3 bg-white dark:bg-slate-800 text-base" />
            <button type="button" disabled={!preview || (!remaining && preview.cash === 0) ||
              (preview.cash === previous && (!editing || (description.trim() || 'Nakit gider') === editing.description))} onClick={() => save(preview.cash)}
              className="st-save rounded-xl bg-indigo-600 px-4 font-bold text-white disabled:opacity-40">{tr('Kaydet', 'Save')}</button>
          </div>
          <div role="status">
            {message || (raw && (preview
              ? labels[0] + ' ' + format(preview.cash) + ' · ' + labels[1] + ' ' + format(preview.net)
              : remaining ? tr('Geçerli bir tutar gir. En fazla ', 'Enter a valid balance up to ') + format(report.net + previous) : tr('Sıfır veya pozitif bir tutar gir.', 'Enter zero or a positive amount.')))}
          </div>
          {editing && <button type="button" onClick={reset}>{tr('Vazgeç','Cancel')}</button>}
          {!remaining && personal.length > 0 && <div className="space-y-2">
            {personal.map(entry=><div key={entry.id} className="flex items-center gap-2 rounded-lg bg-white/70 dark:bg-slate-800 p-2">
              <span className="flex-1 min-w-0 break-words">{entry.description || labels[0]}</span>
              <b>{format(entry.amount)}</b>
              <button type="button" className="text-indigo-700 dark:text-indigo-300" onClick={()=>{
                reset(); setEditingId(entry.id); setRaw(String(entry.amount)); setDescription(entry.description || '')
              }}>{tr('Düzenle','Edit')}</button>
              <button type="button" className="text-red-600 dark:text-red-400" onClick={()=>{
                if (window.confirm(tr('Bu nakit gider kaldırılsın mı?', 'Remove this cash expense?'))) save(0,entry)
              }}>{tr('Kaldır','Remove')}</button>
            </div>)}
            <button type="button" className="font-bold text-indigo-700 dark:text-indigo-300"
              onClick={() => onShowDetails(owner)}>{tr('İşlem detaylarında gör', 'View transaction details')} →</button>
          </div>}
        </fieldset>
      )}
    </section>
  )
}
