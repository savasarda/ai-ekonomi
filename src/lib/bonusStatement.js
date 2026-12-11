const months = 'Ocak Şubat Mart Nisan Mayıs Haziran Temmuz Ağustos Eylül Ekim Kasım Aralık'.split(' ')
const kuruş = s => Number(s.replaceAll('.','').replace(',',''))

// Accept this layout only when every debit reconciles to the printed purchases total.
export function readBonusRows(pages) {
  const text = pages.join('\n').replaceAll('bosluk','\n')
  if (!text.includes('Bonus (TL) Tutar (TL)')) return null
  const totals = [...text.matchAll(/^Toplam\s+[\d.]+,\d{2}\s+([\d.]+,\d{2})\s*$/gm)]
  if (totals.length!==1) return null
  const rows = []
  for (const line of text.split('\n')) {
    const match = line.trim().match(/^(\d\d) (\S+) (\d{4}) (.+)$/)
    if (!match) continue
    const [,day,month,year,body] = match
    if (/^(ÖDEMENİZ İÇİN TEŞEKKÜR EDERİZ |BONUS BEDAVA ALIŞVERİŞ )/.test(body)) continue
    const date = year+'-'+String(months.indexOf(month)+1).padStart(2,'0')+'-'+day
    const amount = body.match(/ ([\d.]+,\d{2})$/)
    if (!amount || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date) return null
    const part = body.match(/x(\d+)=.*? (\d+)\.Taksit/i)
    const description = body.split(/ [\d.]+,\d{2}/)[0].trim()
    if (!description || (/taksit/i.test(body) && !part)) return null
    rows.push({date,description,amount:kuruş(amount[1])/100,kind:'expense',installment:part?part[2]+'/'+part[1]:''})
  }
  return rows.length && rows.reduce((n,r)=>n+Math.round(r.amount*100),0)===kuruş(totals[0][1]) ? rows : null
}

export async function readBonusPdf(file) {
  if (!file || file.size>3100000 || !/\.pdf$/i.test(file.name)) return null
  try {
    const {extractText} = await import('unpdf')
    const {text} = await extractText(new Uint8Array(await file.arrayBuffer()))
    return readBonusRows(text)
  } catch {
    return null
  }
}
