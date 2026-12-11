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

const worldHeader = 'İşlem Tarihi İşlemler Tutar(TL) Kalan Tutar/Taksit Puan'

export function readWorldRows(pages) {
  const lines = pages.join('\n').split('\n').map(l=>l.trim().replace(/\s+/g,' '))
  const first = lines.indexOf(worldHeader)
  const last = lines.findIndex((l,i)=>i>first && /^TOPLAM [\d.]+,\d{2}( |$)/.test(l))
  if (first<0 || last<0) return null
  const rows = []
  let carry = 0
  for (let i=first+1;i<last;i++) {
    const line = lines[i]
    const prior = line.match(/^ÖNCEKİ DÖNEM HESAP ÖZETİ BORCU ([\d.]+,\d{2})$/)
    if (prior) { carry+=kuruş(prior[1]); continue }
    const payment = line.match(/^\d{1,2} \S+ \d{4} ÖDEME-.* \+([\d.]+,\d{2})$/)
    if (payment) { carry-=kuruş(payment[1]); continue }
    if (!/^\d{1,2} \S+ \d{4} /.test(line)) {
      if (/taksidi$/i.test(line)) return null
      continue
    }
    const fields = line.match(/^(\d{1,2}) (\S+) (\d{4}) (.+?) (?:TR|TU) (\+?)([\d.]+,\d{2})(?: |$)/)
    if (!fields) return null
    const [,day,month,year,merchant,credit,amount] = fields
    const m=months.indexOf(month)
    if (m<0 || +day<1 || +day>new Date(Date.UTC(+year,m+1,0)).getUTCDate()) return null
    const part=lines[i+1]?.match(/işlemin (\d+) *\/ *(\d+) taksidi/i)
    const index=part?Number(part[1]):1
    if (part && (credit || !index || index>Number(part[2]) || +part[2]>99)) return null
    if (part) i++
    // The printed date is the original purchase. Clamp month-end dates to the due month.
    const due=new Date(Date.UTC(+year,m+index,0))
    due.setUTCDate(Math.min(+day,due.getUTCDate()))
    rows.push({date:due.toISOString().slice(0,10),description:merchant.replace(/ (ISTANBUL|İSTANBUL|ANKARA|ESKİŞEHİR)$/,''),
      amount:kuruş(amount)/100,kind:credit?'refund':'expense',installment:part?index+'/'+part[2]:''})
  }
  const net=rows.reduce((n,r)=>n+(r.kind==='refund'?-1:1)*Math.round(r.amount*100),0)
  if (!rows.length || carry!==0 || net!==kuruş(lines[last].split(' ')[1])) return null
  for (const refund of rows.filter(r=>r.kind==='refund')) {
    const candidates=rows.filter(r=>r.kind==='expense' && !r.installment && r.description===refund.description &&
      r.date<=refund.date && Date.parse(refund.date)-Date.parse(r.date)<=5*86400000 && r.amount>=refund.amount)
    if (candidates.length!==1) return null
    const debit=candidates[0]
    debit.gross=debit.amount
    debit.refund=refund.amount
    debit.amount=(Math.round(debit.amount*100)-Math.round(refund.amount*100))/100
    debit.kind='net'
  }
  return rows.filter(r=>r.kind!=='refund' && r.amount>0).map(r=>({...r,kind:'expense'}))
}

export async function readStatementPdf(file) {
  if (!file || file.size>3100000 || !/\.pdf$/i.test(file.name)) return null
  let pages
  try {
    const {extractText} = await import('unpdf')
    const {text} = await extractText(new Uint8Array(await file.arrayBuffer()))
    pages=text
  } catch {
    return null
  }
  if (pages.some(page=>page.replace(/\s+/g,' ').includes(worldHeader))) {
    const rows=readWorldRows(pages)
    if (!rows?.length) throw Error('Yapı Kredi toplamı veya iadeler doğrulanamadı. Eksik işlem önerilmemesi için karşılaştırma durduruldu.')
    return rows
  }
  return readBonusRows(pages)
}
