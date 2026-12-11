export const money = cents => (cents/100).toLocaleString('tr-TR',{style:'currency',currency:'TRY'})
export const cents = row => Math.round(Number(row.amount)*100)
const norm = value => String(value || '').toLocaleLowerCase('tr').replaceAll('ı','i').normalize('NFD').replace(/\p{M}/gu,'').replace(/[^a-z0-9]/g,'')
const iso = date => date.toISOString().slice(0,10)
const valid = date => /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) && iso(new Date(date))===date
const sum = rows => rows.reduce((n,r)=>n+cents(r),0)

export function report(plan,rows,categories) {
  const {kind,category,owner,card,merchant,start,end,group} = plan
  if (kind==='unsupported' || !valid(start) || !valid(end) || end<start)
    return 'Kayıtlı gelir, gider ve taksitleri inceleyebilirim. Dönemi ve merak ettiğin harcamayı belirt.'
  const filtered = rows.filter(r =>
    (kind==='income' ? r.type==='gelir' : kind==='installment' ? r.type==='taksitli' : r.type!=='gelir') &&
    (!category || r.category===category) && norm(r.owner).includes(norm(owner)) &&
    norm(r.card).includes(norm(card)) && norm(r.description).includes(norm(merchant)))
  const between = (from,to) => filtered.filter(r=>r.date>=from && r.date<=to)
  const current = between(start,end)
  const label = [kind==='income'?'Kayıtlı gelir':kind==='installment'?'Taksit':'Gider',categories[category],owner,card,merchant].filter(Boolean).join(' · ')
  const lines = [label,start+' – '+end,current.length+' işlem · '+money(sum(current))]
  if (plan.comparePrevious) {
    const before = new Date(Date.parse(start)-86400000)
    const after = new Date(Date.parse(end)+86400000)
    const first = new Date(start)
    if (first.getUTCDate()===1 && after.getUTCDate()===1) {
      const months = (after.getUTCFullYear()-first.getUTCFullYear())*12+after.getUTCMonth()-first.getUTCMonth()
      first.setUTCMonth(first.getUTCMonth()-months)
    } else first.setTime(+before-(Date.parse(end)-Date.parse(start)))
    const prior = sum(between(iso(first),iso(before)))
    lines.push(iso(first)+' – '+iso(before)+' · '+money(prior),'Fark '+money(sum(current)-prior))
  }
  const groups = new Map()
  for (const r of current) {
    const key = ({category:categories[r.category],owner:r.owner,card:r.card,month:r.date.slice(0,7),merchant:r.description,day:r.date})[group] || 'Diğer'
    groups.set(key,(groups.get(key)||0)+cents(r))
  }
  if (groups.size>1 || group!=='category') {
    for (const [key,value] of [...groups].sort((a,b)=>b[1]-a[1]).slice(0,10)) lines.push(key+' · '+money(value))
    if (groups.size>10) lines.push('İlk 10 grup gösteriliyor.')
  }
  return lines.join('\n')
}

export function reconcile(bank,records,start,end) {
  const remaining = new Set(records)
  const changes = bank.map(row=>{
    const description = row.description.replace(/\[[^\]]*\]/g,'').trim().slice(0,120)
    const part = row.installment
    const [n,total] = part.split('/').map(Number)
    const safe = row.kind==='expense' && valid(row.date) && row.date>=start && row.date<=end &&
      norm(description) && cents(row)>0 && cents(row)<1e11 && Math.abs(cents(row)-row.amount*100)<1e-5 &&
      (!part || (/^\d{1,2}\/\d{1,2}$/.test(part) && n>0 && n<=total))
    return {action:safe?'add':'review',row:{...row,description},key:norm(description)}
  })
  // Reserve exact matches before considering a date shift or amount correction.
  for (const pass of ['exact','near','change']) {
    for (const item of changes.filter(i=>i.action==='add')) {
      const {row,key} = item
      const candidates = [...remaining].filter(r=>{
        const part = r.description?.match(/\((\d+\/\d+)\)/)?.[1] || ''
        const name = norm(r.description?.replace(/\[[^\]]*\]|\(\d+\/\d+\)/g,''))
        if (key!==name || part!==row.installment) return false
        const days = Math.abs(Date.parse(r.date)-Date.parse(row.date))/86400000
        if (pass==='change') return days===0 && cents(r)!==cents(row)
        return cents(r)===cents(row) && (pass==='exact'?days===0:days<=3)
      })
      if (!candidates.length || (pass!=='exact' && candidates.length!==1)) continue
      item.old = candidates[0]
      remaining.delete(item.old)
      item.action = pass==='change'?'change':pass==='near'?'near':'match'
    }
  }
  for (const old of remaining) changes.push({action:'remove',old,row:old})
  return changes
}

export function mutations(items,accountId,familyId) {
  return items.map(({action,row,old})=>{
    if (action==='add') return {id:crypto.randomUUID(),family_id:familyId,account_id:accountId,
      amount:cents(row)/100,date:row.date,description:row.description+(row.installment?' ('+row.installment+')':''),
      type:row.installment?'taksitli':'tek cekim',status:1}
    if (!['change','remove'].includes(action) || old.account_id!==accountId || old.family_id!==familyId)
      throw Error('Kart veya aile değişti.')
    const {id,family_id,account_id,amount,date,description,type,status} = old
    return {id,family_id,account_id,amount:action==='change'?cents(row)/100:amount,date,description,type,status:action==='remove'?0:status}
  })
}
