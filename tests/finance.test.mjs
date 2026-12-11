import test from 'node:test'
import assert from 'node:assert/strict'
import { reconcile, mutations, report } from '../src/lib/finance.js'
import finance from '../netlify/functions/finance.mjs'

const bank = {date:'2026-12-03',description:'MİGROS',amount:12.34,kind:'expense',installment:''}
const db = {id:'1',date:bank.date,description:'Migros [kategori:market]',amount:12.34,family_id:'f',account_id:'a',type:'tek cekim',status:1}
const match = (rows,existing)=>reconcile(rows,existing,'2026-12-01','2026-12-31')
test('exact before shifted date and each record used once',()=>{
  assert.deepEqual(match([{...bank,date:'2026-12-02'},bank],[db]).map(x=>x.action),['add','match'])
  assert.equal(match([bank],[{...db,date:'2026-12-04'}])[0].action,'near')
})
test('different installment and refund cannot overwrite an expense',()=>{
  const rows = match([{...bank,installment:'2/6'},{...bank,kind:'refund'},{...bank,date:'2026-11-30'}],[{...db,description:'Migros (1/6)'}])
  assert.deepEqual(rows.map(x=>x.action),['add','review','review','remove'])
  assert.throws(()=>mutations([rows[1]],'a','f'))
  const [added,removed] = mutations([rows[0],rows[3]],'a','f')
  assert.equal(removed.status,0)
  assert.equal(added.amount,12.34)
  assert.equal(match([{...bank,installment:'2/6'}],[added])[0].action,'match')
})
test('correction preserves id and is scoped',()=>{
  const changes = match([{...bank,amount:56}],[db])
  assert.deepEqual(mutations(changes,'a','f'),[{...db,amount:56}])
  assert.throws(()=>mutations(changes,'b','f'))
})
test('month comparison uses previous calendar month and excludes income',()=>{
  const r = {...db,category:'market'}
  const answer = report({start:'2026-12-01',end:'2026-12-31',category:'market',kind:'expense',comparePrevious:true,group:'category'},
    [r,r,{...r,type:'gelir'},{...r,date:'2026-11-30'}],{market:'Market'})
  assert.match(answer,/2 işlem .*24,68/)
  assert.match(answer,/2026-11-01 .*2026-11-30 .*12,34/)
})
test('production handler refuses unauthenticated requests',async()=>{
  assert.equal((await finance(new Request('https://example.org',{method:'POST'}))).status,401)
})

test('small rounding difference with merchant suffix preserves the installment',()=>{
  const old={...db,description:'Example (6/6)',amount:1666.67}
  const items=match([{...bank,description:'EXAMPLE TURKEY',installment:'6/6',amount:1666.50}],[old])
  assert.equal(items[0].action,'rounding')
  assert.deepEqual(mutations(items,'a','f'),[{...old,amount:1666.50}])
})
test('date shift with different names remains a suggestion',()=>{
  const items=match([bank],[{...db,date:'2026-12-04',description:'Another shop'}])
  assert.equal(items[0].action,'shift')
  assert.throws(()=>mutations(items,'a','f'))
})
test('same-day repeated charges combine only once and retain their total',()=>{
  const items=match([bank,bank,bank,bank],[{...db,description:'Transport',amount:49.36}])
  assert.equal(items.length,1)
  assert.equal(items[0].action,'group')
  assert.equal(items[0].parts.length,4)
  assert.equal(items[0].row.amount,49.36)
  assert.throws(()=>mutations(items,'a','f'))
})
test('ambiguous records cannot be removed or silently paired',()=>{
  const items=match([bank],[{...db,description:'One'},{...db,id:'2',description:'Two'}])
  assert.equal(items.length,1)
  assert.equal(items[0].action,'ambiguous')
  assert.equal(items[0].options.length,2)
  assert.throws(()=>mutations(items,'a','f'))
})
test('rounding chooses the merchant before a same-value unrelated expense',()=>{
  const items=match([{...bank,description:'Example.com',amount:499.99}],
    [{...db,description:'Other',amount:500},{...db,id:'2',description:'Example',amount:500}])
  assert.deepEqual(items.map(i=>[i.action,i.old.id]),[['rounding','2'],['remove','1']])
})

test('merchant word survives unrelated product and payment processor text',()=>{
  const rows=[{...bank,description:'SHOPNAME ONLINE SATIS',installment:'2/3'},
    {...bank,description:'PAY*Example',amount:99}]
  const old=[{...db,description:'Shopname ayna (2/3)',amount:12.35},
    {...db,id:'2',description:'Example-Video',date:'2026-12-06',amount:99}]
  assert.deepEqual(match(rows,old).map(i=>i.action),['rounding','near'])
})
test('generic words do not trigger amount correction',()=>{
  assert.deepEqual(match([{...bank,description:'Bir Market'}],[{...db,description:'Diger Market',amount:12.35}]).map(i=>i.action),['add','remove'])
})

test('different descriptions can match within five days but not six',()=>{
  const other={...db,description:'Farklı açıklama'}
  assert.equal(match([bank],[{...other,date:'2026-12-08'}])[0].action,'shift')
  assert.deepEqual(match([bank],[{...other,date:'2026-12-09'}]).map(i=>i.action),['add','remove'])
})
test('boundary charges match once and never become new transactions',()=>{
  const items=match([{...bank,date:'2026-11-30'}],[{...db,description:'Başka'}])
  assert.equal(items[0].action,'boundary')
  assert.throws(()=>mutations(items,'a','f'))
  assert.equal(match([{...bank,date:'2026-11-30'}],[])[0].action,'review')
  assert.equal(match([{...bank,date:'2026-11-30'},bank],[db])[0].action,'review')
})
test('uncertain boundary candidates cannot be removed',()=>{
  const items=match([{...bank,date:'2026-11-30'}],[db,{...db,id:'other'}])
  assert.deepEqual(items.map(i=>i.action),['review'])
  assert.equal(items[0].options.length,2)
})
test('projected balance reflects all selected items in cents',async()=>{
  const {remainingDifference}=await import('../src/lib/finance.js')
  const totals={appTotal:5397517,bankTotal:5347491}
  const selected=[{action:'rounding',old:{amount:100},row:{amount:99.74}}]
  assert.equal(remainingDifference(totals,selected),50000)
  selected.push({action:'remove',old:{amount:500}})
  assert.equal(remainingDifference(totals,selected),0)
  assert.equal(remainingDifference(totals,[...selected,{action:'add',row:{amount:1}}]),100)
})
test('verified PDF parsing preserves identical debits and rejects incomplete totals',async()=>{
  const {readBonusRows}=await import('../src/lib/bonusStatement.js')
  const sample='Bonus (TL) Tutar (TL)\n01 Kasım 2026 TEST 17,00\n01 Kasım 2026 TEST 17,00\n02 Kasım 2026 SHOP 12,00x3=36,00 2.Taksit 12,00\nToplam 0,00 46,00'
  const rows=readBonusRows([sample])
  assert.equal(rows.length,3)
  assert.equal(rows[2].installment,'2/3')
  assert.equal(readBonusRows([sample.replace('46,00','47,00')]),null)
})

test('World statement shifts installment to due month and nets the linked refund',async()=>{
  const {readWorldRows}=await import('../src/lib/bonusStatement.js')
  const sample=[
    'İşlem Tarihi İşlemler Tutar(TL) Kalan Tutar/Taksit Puan',
    'ÖNCEKİ DÖNEM HESAP ÖZETİ BORCU 25,00',
    '06 Şubat 2026 ÖDEME-İNTERNET BANKACILIĞI +25,00',
    '01 Şubat 2026 SHOP TR 120,00 4',
    '02 Şubat 2026 SHOP TR +18,00 -2',
    '31 Ocak 2026 STORE TR 499,00 499,00 / 1',
    "1.497,00 TL'lik işlemin 2 / 3 taksidi",
    'TOPLAM 601,00 2'
  ].join('\n')
  const rows=readWorldRows([sample])
  assert.equal(rows.length,2)
  assert.equal(rows[0].amount,102)
  assert.equal(rows[1].date,'2026-02-28')
  assert.equal(rows[1].installment,'2/3')
  assert.equal(readWorldRows([sample.replace('601,00','602,00')]),null)
  assert.equal(readWorldRows([sample.replace('SHOP TR +','OTHER TR +')]),null)
})
test('same-day installment discrepancy requires separate selection and preserves old label',async()=>{
  const {remainingDifference}=await import('../src/lib/finance.js')
  const old={...db,description:'Service (4/12)',amount:500}
  const items=match([{...bank,amount:499,installment:'4/12'}],[old])
  assert.equal(items[0].action,'installmentDiff')
  assert.equal(remainingDifference({appTotal:50000,bankTotal:49900},items),0)
  assert.deepEqual(mutations(items,'a','f'),[{...old,amount:499}])
})
