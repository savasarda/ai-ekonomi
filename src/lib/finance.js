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

const genericWords = new Set(['market','gida','ticaret','odeme','online','satis','magaza','taksit','otomatik','hizmet','turkey','turkiye','sanayi','iyzico','moka','applepay','banka','kart','giyim','alisveris','paytr','mobil'])
function merchantWords(text) {
  return (text || '').replace(/\[[^\]]*\]/g,'').split(/[^\p{L}\d]+/u).map(norm)
    .filter(word=>word.length>=4 && /[a-z]/.test(word) && !genericWords.has(word))
}

export function reconcile(bank,records,start,end) {
  const remaining = new Set(records)
  const changes = bank.map(row=>{
    const description = row.description.replace(/\[[^\]]*\]/g,'').trim().slice(0,120)
    const part = row.installment
    const [n,total] = part.split('/').map(Number)
    const safe = row.kind==='expense' && valid(row.date) &&
      norm(description) && cents(row)>0 && cents(row)<1e11 && Math.abs(cents(row)-row.amount*100)<1e-5 &&
      (!part || (/^\d{1,2}\/\d{1,2}$/.test(part) && n>0 && n<=total))
    const outside = row.date<start || row.date>end
    return {action:!safe?'review':outside?'outside':'add',row:{...row,description},key:norm(description),words:merchantWords(description)}
  })
  const pending = ()=>changes.filter(i=>i.action==='add')
  const info = new Map(records.map(r=>[r,{
    part:r.description?.match(/\((\d+\/\d+)\)/)?.[1] || '',
    name:norm(r.description?.replace(/\[[^\]]*\]|\(\d+\/\d+\)/g,'')),
    time:Date.parse(r.date),value:cents(r),words:merchantWords(r.description)
  }]))
  function candidate({row,key,words},r) {
    const {part,name,time,value} = info.get(r)
    if (part!==row.installment || value<=0) return
    const days = Math.abs(time-Date.parse(row.date))/86400000
    if (days>5) return
    const delta = Math.abs(value-cents(row))
    const similar = name===key || words.some(w=>info.get(r).words.includes(w)) ||
      (Math.min(name.length,key.length)>=4 && !genericWords.has(name) && !genericWords.has(key) &&
      (name.includes(key) || key.includes(name)))
    if (!days && !delta && key===name) return 'match'
    if (similar && !delta) return days?'near':'similar'
    if (similar && delta<=25 && delta<=value*0.01) return 'rounding'
    if (!delta && !days) return 'possible'
    if (!delta) return 'shift'
    if (part && !days && delta<=100 && delta<=value*0.01) return 'installmentDiff'
    if (!days && key===name) return 'change'
  }
  // Exact duplicates consume one record each. Otherwise require uniqueness in both directions.
  function pair(action) {
    const links = new Map(), counts = new Map()
    for (const item of pending()) {
      const options = []
      for (const old of remaining) {
        if (candidate(item,old)!==action) continue
        options.push(old)
        counts.set(old,(counts.get(old)||0)+1)
      }
      links.set(item,options)
    }
    for (const [item,options] of links) {
      const old = options.find(r=>remaining.has(r))
      if (!old || (action!=='match' && (options.length!==1 || counts.get(old)!==1))) continue
      Object.assign(item,{action,old})
      remaining.delete(old)
    }
  }
  for (const action of ['match','similar','possible','near']) pair(action)

  // Only combine a complete same-day merchant group, never arbitrary subsets.
  const groups = new Map()
  for (const item of pending()) {
    if (item.row.installment) continue
    const key = item.row.date+'|'+item.key
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key).push(item)
  }
  const batches = [...groups.values()].filter(g=>g.length>1).map(group=>({
    group,date:group[0].row.date,total:sum(group.map(i=>i.row))
  }))
  for (const {group,date,total} of batches) {
    const options = [...remaining].filter(r=>r.date===date && !info.get(r).part && cents(r)===total)
    if (options.length!==1 || batches.filter(b=>b.date===date && b.total===total).length!==1 ||
      pending().some(i=>i.row.date===date && cents(i.row)===total)) continue
    const [old] = options
    Object.assign(group[0],{action:'group',old,parts:group.map(i=>i.row),
      row:{...group[0].row,amount:total/100}})
    for (const item of group.slice(1)) item.action='groupMember'
    remaining.delete(old)
  }
  for (const action of ['shift','rounding','installmentDiff','change']) pair(action)
  for (const item of pending()) {
    const options = [...remaining].filter(r=>candidate(item,r))
    if (!options.length) continue
    item.action='ambiguous'
    item.options=options
    for (const old of options) info.get(old).ambiguous=true
  }
  // Only include out-of-period bank rows when a unique in-period charge backs them.
  const edges = changes.filter(i=>i.action==='outside')
  const available = [...remaining].filter(r=>!info.get(r).ambiguous)
  const boundary = edges.map(item=>({item,options:available.filter(r=>
    cents(item.row)===cents(r) && candidate(item,r))}))
  for (const {item,options} of boundary) {
    if (!options.length) { item.action='review'; continue }
    if (options.length===1 && boundary.filter(b=>b.options.includes(options[0])).length===1) {
      Object.assign(item,{action:'boundary',old:options[0]})
      remaining.delete(options[0])
    } else {
      Object.assign(item,{action:'review',options})
      for (const r of options) info.get(r).ambiguous=true
    }
  }
  for (const old of remaining) if (!info.get(old).ambiguous) changes.push({action:'remove',old,row:old})
  return changes.filter(i=>i.action!=='groupMember')
}

export function remainingDifference(preview,selected) {
  return selected.reduce((diff,{action,row,old})=>{
    if (action==='add') return diff+cents(row)
    if (action==='remove') return diff-cents(old)
    if (['change','rounding','installmentDiff'].includes(action)) return diff+cents(row)-cents(old)
    return diff
  },preview.appTotal-preview.bankTotal)
}

export function mutations(items,accountId,familyId) {
  return items.map(({action,row,old})=>{
    if (action==='add') return {id:crypto.randomUUID(),family_id:familyId,account_id:accountId,
      amount:cents(row)/100,date:row.date,description:row.description+(row.installment?' ('+row.installment+')':''),
      type:row.installment?'taksitli':'tek cekim',status:1}
    if (!['change','rounding','installmentDiff','remove'].includes(action) || old.account_id!==accountId || old.family_id!==familyId)
      throw Error('Kart veya aile değişti.')
    const {id,family_id,account_id,amount,date,description,type,status} = old
    return {id,family_id,account_id,amount:action==='remove'?amount:cents(row)/100,date,description,type,status:action==='remove'?0:status}
  })
}
