export default function InstallmentLadder({ ladder, currentMonth, selectedMonth, dateLabel, money, language }) {
  const en = language === 'en'
  const monthName = month => dateLabel(`${month}-01`, { month: 'long', year: 'numeric' })
  return (
    <div className="mt-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-900/70">
      <h4 className="mb-1 text-xs font-bold text-slate-900 dark:text-slate-100">{en ? 'Installment timeline' : 'Taksit Merdiveni'}</h4>
      <ol className="divide-y divide-slate-200 dark:divide-slate-700">
        {ladder.rows.map(row => (
          <li key={row.month} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 py-2 text-xs">
            <div className="min-w-0">
              <p className={`font-bold ${row.month === selectedMonth ? 'text-indigo-700 dark:text-indigo-300' : 'text-slate-800 dark:text-slate-200'}`}>{monthName(row.month)}</p>
              <p className="text-slate-500 dark:text-slate-400">
                {[row.steps.join(', '), row.month > currentMonth ? (en ? 'Upcoming' : 'Gelecek') : null].filter(Boolean).join(' · ')}
              </p>
              {row.refund !== 0 && <p className="text-emerald-700 dark:text-emerald-300">{en ? 'Refund' : 'İade'} {money(row.refund / 100)}</p>}
            </div>
            <div className="text-right font-bold text-slate-800 dark:text-slate-200">
              {row.charge !== 0 && <p>{money(row.charge / 100)}</p>}
              {row.refund !== 0 && <p className="font-medium">Net {money((row.charge + row.refund) / 100)}</p>}
            </div>
          </li>
        ))}
      </ol>
      {ladder.finalMonth && (
        <p className="mt-2 rounded-lg bg-indigo-100 px-3 py-2 text-xs font-semibold text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200">
          {en ? `Final installment: ${monthName(ladder.finalMonth)}.` : `Son taksit ${monthName(ladder.finalMonth)} döneminde.`}
          {ladder.reduction > 0 && (en
            ? ` From ${monthName(ladder.nextMonth)}, the monthly cost of this purchase drops by ${money(ladder.reduction / 100)}.`
            : ` ${monthName(ladder.nextMonth)} döneminden itibaren bu alışverişin aylık yükü ${money(ladder.reduction / 100)} azalır.`)}
        </p>
      )}
    </div>
  )
}
