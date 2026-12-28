import { useLayoutEffect, useRef, useState } from 'react'
import { Sparkles, X, Send, FileCheck2, MessagesSquare } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { cents, money, mutations, reconcile, report, remainingDifference } from '../lib/finance'

const labels = {
  installmentDiff:'Taksit tutarı farklı · incele',
  boundary:'Dönem sınırında olası eşleşme', add:'Yalnız ekstrede · ekle', remove:'Yalnız uygulamada · incele', ambiguous:'Birden fazla aday',
  change:'Tutarı düzelt', rounding:'Kuruş farkı · düzelt', review:'Elle incele',
  group:'Olası toplu kayıt', possible:'Olası eşleşme · aynı gün ve tutar',
  shift:'Olası eşleşme · farklı gün ve açıklama', near:'Yakın tarih',
  similar:'Benzer açıklama', match:'Eşleşti'
}
const fields = 'id,family_id,account_id,amount,date,description,type,status'
const input = 'w-full min-w-0 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 p-3 text-sm'
const dateInput = input+' block box-border max-w-full min-w-0! appearance-none h-12 px-2! text-left [&::-webkit-date-and-time-value]:min-w-0 [&::-webkit-date-and-time-value]:text-left'
const primary = 'rounded-xl bg-indigo-600 text-white font-semibold p-3 disabled:opacity-40'
const today = new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Istanbul'})

async function readFile(file) {
  if (!file || file.size>3100000) throw Error('En fazla 3 MB dosya seçin.')
  if (/\.xlsx$/i.test(file.name)) {
    const {default:read} = await import('read-excel-file/browser')
    const sheets = await read(file)
    return {mime:'xlsx',file:JSON.stringify(sheets)}
  }
  const data = await new Promise((resolve,reject)=>{
    const reader = new FileReader()
    reader.onload = ()=>resolve(reader.result)
    reader.onerror = ()=>reject(Error('Dosya okunamadı.'))
    reader.readAsDataURL(file)
  })
  return {mime:file.type,file:data.split(',')[1]}
}

async function ask(body) {
  const {data:{session}} = await supabase.auth.getSession()
  const response = await fetch('/.netlify/functions/finance',{method:'POST',
    headers:{'Content-Type':'application/json',...(session?{Authorization:'Bearer '+session.access_token}:{})},
    body:JSON.stringify(body)})
  const result = await response.json().catch(()=>null)
  if (!response.ok || !result) throw Error(result?.error || 'Asistan servisine ulaşılamadı.')
  return result
}

async function transactions(family,account,start,end) {
  const rows = []
  while (true) {
    let query = supabase.from('transactions').select(fields).eq('family_id',family).eq('status',1).order('id').limit(500)
    if (account) query = query.eq('account_id',account).gte('date',start).lte('date',end).neq('type','gelir')
    if (rows.length) query = query.gt('id',rows.at(-1).id)
    const {data,error} = await query
    if (error) throw Error('İşlemler alınamadı. Oturumu kontrol edin.')
    rows.push(...data)
    if (data.length<500) return rows
  }
}

export default function FinanceAssistant({family,accounts,users,categoryOf,categories,clean,refresh,local}) {
  const dialog = useRef(null)
  const history = useRef(null)
  const composer = useRef(null)
  const [mode,setMode] = useState('chat')
  const [messages,setMessages] = useState([])
  const [question,setQuestion] = useState('')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [account,setAccount] = useState('')
  const [start,setStart] = useState(today.slice(0,8)+'01')
  const [end,setEnd] = useState(today)
  const [file,setFile] = useState(null)
  const [preview,setPreview] = useState(null)
  const [selected,setSelected] = useState([])
  const [undo,setUndo] = useState(null)
  const [notice,setNotice] = useState('')
  const difference = preview ? remainingDifference(preview,selected) : 0
  const rounding = preview?.items.filter(i=>i.action==='rounding' && !selected.includes(i)) || []
  useLayoutEffect(()=>{
    if (mode==='chat' && history.current) history.current.scrollTop=history.current.scrollHeight
  },[messages,mode,busy,error])
  useLayoutEffect(()=>{
    if (mode!=='chat') return
    const panel=dialog.current
    const list=history.current
    const viewport=window.visualViewport
    function resize() {
      const height=viewport?.height ?? window.innerHeight
      const gap=Math.round(height*(height<540 ? 0.03 : 0.06))
      const top='max('+gap+'px, env(safe-area-inset-top, 0px))'
      const bottom='max('+gap+'px, env(safe-area-inset-bottom, 0px))'
      panel.style.height='calc('+height+'px - '+top+' - '+bottom+')'
      panel.style.top='calc('+(viewport?.offsetTop ?? 0)+'px + '+top+')'
      if (panel.open) list.scrollTop=list.scrollHeight
    }
    resize()
    viewport?.addEventListener('resize',resize)
    viewport?.addEventListener('scroll',resize)
    window.addEventListener('resize',resize)
    return ()=>{
      viewport?.removeEventListener('resize',resize)
      viewport?.removeEventListener('scroll',resize)
      window.removeEventListener('resize',resize)
      panel.style.height=''
      panel.style.top=''
    }
  },[mode])
  const owner = id=>users.find(u=>u.id===id)?.name
  const card = accounts.find(a=>a.id===account)
  const categoryNames = Object.fromEntries(categories.map(c=>[c.id,c.tr]))
  async function run(fn) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await fn() } catch(e) { setError(e.message || 'İşlem tamamlanamadı.') }
    finally { setBusy(false) }
  }
  async function chat() {
    const plan = await ask({question,previous:messages[0]?.plan})
    const rows = (await transactions(family)).flatMap(r=>{
      const cash = r.type==='cash'
      const a = accounts.find(a=>a.id===r.account_id)
      const person = owner(cash?r.id.split(':').slice(3).join(':'):a?.userId)
      if (!person) return []
      return [{...r,owner:person,card:cash?'Nakit':a?.name,category:categoryOf(r),description:clean(r.description)}]
    })
    const answer = report(plan,rows,categoryNames)
    setMessages(prev=>[{question,answer,plan},...prev].slice(0,12))
    setQuestion('')
  }
  async function scan() {
    if (!card || !start || !end || start>end) throw Error('Kartı ve ekstre dönemini kontrol edin.')
    setPreview(null)
    setNotice('')
    setSelected([])
    const { readStatementPdf } = await import('../lib/bonusStatement')
    const localRows = await readStatementPdf(file)
    const rows = localRows || (await ask({...await readFile(file),period:start+'/'+end})).rows
    if (!rows?.length) throw Error('Ekstrede işlem bulunamadı.')
    const records = await transactions(family,account,start,end)
    const items = reconcile(rows,records,start,end)
    if (!items.some(i=>!['review','remove'].includes(i.action))) throw Error('Seçilen dönemde doğrulanabilir harcama yok.')
    const bankTotal = items.reduce((n,i)=>n+(['remove','review'].includes(i.action)?0:cents(i.row)),0)
    const appTotal = records.reduce((n,r)=>n+cents(r),0)
    setPreview({items,records,bankTotal,appTotal,verified:!!localRows})
  }
  async function save(reverse=false) {
    const batch = reverse?undo:null
    const id = batch?.account || account
    if (!accounts.some(a=>a.id===id) || local) throw Error('Kayıt için yetkili oturum gerekli.')
    const changes = reverse?batch.before:mutations(selected,id,family)
    const removals = selected.filter(i=>i.action==='remove').length
    if (!changes.length || !window.confirm(reverse?'Son mutabakat geri alınsın mı?':card.name+' · '+changes.length+' değişiklik kaydedilsin mi?'+
      (removals?'\n'+removals+' kayıt pasife alınacak.':'')+'\nKalan fark '+money(difference))) return
    const current = await transactions(family,id,batch?.start||start,batch?.end||end)
    const expected = batch?.expected || preview.records
    const signature = rows=>JSON.stringify([...rows].sort((a,b)=>a.id.localeCompare(b.id)).map(r=>fields.split(',').map(k=>r[k])))
    if (signature(current)!==signature(expected)) throw Error('Kart kayıtları değişti. Ekstreyi tekrar karşılaştırın.')
    if (reverse) {
      const {data,error} = await supabase.from('transactions').select(fields).eq('family_id',family).eq('account_id',id).in('id',batch.after.map(r=>r.id))
      if (error || signature(data)!==signature(batch.after)) throw Error('Kayıtlar değişti. Geri alma durduruldu.')
    }
    const {data,error} = await supabase.from('transactions').upsert(changes).select(fields)
    if (error || data?.length!==changes.length) throw Error('Kayıt doğrulanamadı. Tekrar denemeden önce ekstreyi yenileyin.')
    const untouched = current.filter(r=>!changes.some(c=>c.id===r.id))
    setUndo(reverse?null:{account,start,end,after:data,expected:[...untouched,...data.filter(r=>r.status===1)],
      before:changes.map(c=>current.find(r=>r.id===c.id)||{...c,status:0})})
    setPreview(null)
    setSelected([])
    setNotice(reverse?'Son mutabakat geri alındı.':changes.length+' değişiklik kaydedildi. Kalan fark '+money(difference))
    await refresh()
  }
  return <>
    <button aria-label="Finans asistanı" title="Finans asistanı" onClick={()=>dialog.current.showModal()}
      className="fixed right-4 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-30 rounded-full bg-indigo-600 text-white p-3.5 shadow-lg hover:bg-indigo-700"><Sparkles size={22}/></button>
    <dialog ref={dialog} className={'m-auto bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-white backdrop:bg-slate-950/50 shadow-2xl '+(mode==='chat'
      ? 'open:flex flex-col overflow-hidden w-[94vw] max-w-3xl h-[88dvh] max-h-none bottom-auto mt-0 rounded-3xl'
      : 'w-[94vw] max-w-lg max-h-[88dvh] rounded-3xl')}
      onTouchStart={e=>e.stopPropagation()} onTouchEnd={e=>e.stopPropagation()}>
      <div className="sticky top-0 z-10 shrink-0 bg-white dark:bg-slate-800 p-4 pt-5 space-y-3">
        <div className="flex items-center gap-2"><Sparkles className="text-indigo-500"/><h2 className="font-bold grow">Finans asistanı</h2>
          <button aria-label="Kapat" onClick={()=>dialog.current.close()}><X/></button></div>
        <div className="flex gap-1 rounded-xl bg-slate-100 dark:bg-slate-900 p-1">
          {['chat','bank'].map(m=><button key={m} disabled={busy} onClick={()=>{setMode(m);setError('');if(m==='chat') setFile(null)}}
            className={'flex flex-1 items-center justify-center gap-1 rounded-lg py-2 text-sm font-semibold '+(m===mode?'bg-indigo-600 text-white':'')}>
            {m==='chat'?<><MessagesSquare size={16}/>Sohbet</>:<><FileCheck2 size={16}/>Mutabakat</>}</button>)}
        </div>
      </div>
      <div ref={history} className={'p-4 space-y-3 text-sm '+(mode==='chat'?'min-h-0 flex-1 overflow-y-auto overscroll-contain sm:p-6':'')}>
        {local && <p>Yerel deneme · Mutabakat kaydı kapalı.</p>}
        {mode==='chat'?<>
          <p className="text-xs text-slate-500 dark:text-slate-400">Sorun OpenAI’a gönderilir. Hesaplamalar cihazında yapılır.</p>
          {!messages.length && !question.trim() && !busy && ['Geçen ay en çok hangi işyerlerine harcadım?','Bu ayki taksitlerimi kartlara göre göster','Bu ay giderlerimi geçen ayla karşılaştır'].map(q=>
            <button className={input+' text-left hover:border-indigo-400'} key={q} onClick={()=>{setQuestion(q);composer.current.focus()}}>{q}</button>)}
          <div role="log" aria-label="Sohbet geçmişi" className="space-y-5 leading-relaxed [overflow-wrap:anywhere]">
            {[...messages].reverse().map((m,i)=><div key={i} className="space-y-3">
              <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-3 text-white">{m.question}</p>
              <p className="w-fit max-w-[95%] whitespace-pre-line rounded-2xl rounded-bl-sm bg-white px-4 py-3 shadow-sm dark:bg-slate-800">{m.answer}</p>
            </div>)}
            {busy && <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-3 text-white">{question}</p>}
          </div>
        </>:<fieldset disabled={busy} className="space-y-3 min-w-0">
          <select aria-label="Kart" className={input} value={account} onChange={e=>{setAccount(e.target.value);setPreview(null)}}>
            <option value="">Kart seç</option>{accounts.map(a=><option key={a.id} value={a.id}>{owner(a.userId)} · {a.name}</option>)}
          </select>
          <div className="grid min-w-0 grid-cols-1 min-[380px]:grid-cols-2 gap-2">
            <label className="block min-w-0 space-y-1"><span className="block">Başlangıç</span><input type="date" className={dateInput} value={start} onChange={e=>{setStart(e.target.value);setPreview(null)}}/></label>
            <label className="block min-w-0 space-y-1"><span className="block">Hesap kesimi</span><input type="date" className={dateInput} value={end} onChange={e=>{setEnd(e.target.value);setPreview(null)}}/></label>
          </div>
          <p>PDF, XLSX veya görsel · En fazla 3 MB. Desteklenen Bonus ve Yapı Kredi PDF’leri cihazda okunur. Diğer belgeler OpenAI’a gönderilir. Hassas bilgileri önce gizle.</p>
          <input type="file" className={input} accept=".pdf,.xlsx,.png,.jpeg,.jpg,.webp" onChange={e=>{setFile(e.target.files[0]);setPreview(null)}}/>
          <button className={primary+' w-full'} disabled={!file||!card} onClick={()=>run(scan)}>Ekstreyi karşılaştır</button>
          {notice && <p role="status">{notice}</p>}
          {undo && <button className="underline" onClick={()=>run(()=>save(true))}>Son mutabakatı geri al · {accounts.find(a=>a.id===undo.account)?.name} · {undo.start} – {undo.end}</button>}
        </fieldset>}
        {busy && <p role="status">İşleniyor…</p>}
        {error && <p role="alert" className="text-red-500">{error}</p>}
        {mode==='bank' && preview && <>
          <div className={input+' space-y-1'}>
            {preview.verified && <p className="font-medium text-emerald-700 dark:text-emerald-400">PDF’deki işlem toplamı cihazda doğrulandı.</p>}
            <p>Ekstre harcamaları · {money(preview.bankTotal)}</p>
            <p>Uygulama · {money(preview.appTotal)}</p>
            <b>Fark (uygulama − ekstre) · {money(preview.appTotal-preview.bankTotal)}</b>
            {preview.items.some(i=>i.row.refund) && <p>Eşleşen iadeler düşüldü · {money(preview.items.reduce((n,i)=>n+Math.round((i.row.refund||0)*100),0))}</p>}
            <small className="block">Aynı tutarda 5 güne kadar tarih farkı dikkate alınır. Dönem dışından yalnızca tek adayla eşleşen satırlar toplama katılır. Elle incelenecek satırlar hariçtir.</small>
            {rounding.length>0 && <button type="button" disabled={busy||local} className="py-2 font-semibold text-indigo-600 dark:text-indigo-300" onClick={()=>setSelected(prev=>[...prev,...rounding])}>Kuruş düzeltmelerini seç ({rounding.length})</button>}
          </div>
          <p>Yalnızca seçtiğin kayıtlar değişir. Eksik okunan satırları, tarihleri ve iadeleri kontrol et. Kaldırılan kayıtlar pasife alınır. Son işlemi bu ekrandan ayrılmadan geri alabilirsin.</p>
          {Object.entries(labels).map(([action,label])=>{
            const items = preview.items.filter(i=>i.action===action)
            if (!items.length) return null
            const editable = ['add','change','remove','rounding','installmentDiff'].includes(action)
            return <details key={action} open={!['match','similar','possible','near'].includes(action)} className={input}>
              <summary className="font-semibold cursor-pointer">{label} ({items.length})</summary>
              {items.map((item,i)=><label key={i} className="flex gap-2 py-3 border-b border-slate-200 items-center">
                {editable && <input type="checkbox" disabled={busy||local} checked={selected.includes(item)} onChange={e=>setSelected(e.target.checked?[...selected,item]:selected.filter(s=>s!==item))}/>}
                <span className="flex-1 break-words min-w-0">{clean(item.row.description)} {item.row.installment}
                  <small className="block">{item.row.date} {item.row.kind==='refund' && '· İade'} {item.old && item.old.date!==item.row.date && '· '+Math.abs(Date.parse(item.old.date)-Date.parse(item.row.date))/86400000+' gün fark'}</small>
                  {action==='remove' && cents(item.old)===difference && !selected.includes(item) && <small className="block text-amber-700 dark:text-amber-300">Kalan farkla aynı tutar. Mükerrer olup olmadığını kontrol et.</small>}
                  {item.parts && <small className="block">{item.parts.map(r=>money(cents(r))).join(' + ')}</small>}
                  {item.row.refund && <small className="block">{money(Math.round(item.row.gross*100))} − {money(Math.round(item.row.refund*100))} iade</small>}
                  {action!=='remove' && action!=='match' && (item.options || (item.old?[item.old]:[])).map(r=>
                    <small key={r.id} className="block text-indigo-600 dark:text-indigo-300">Uygulama · {clean(r.description)} · {r.date} · {money(cents(r))}</small>)}
                </span>
                <span>{money(cents(item.row))}</span>
              </label>)}
            </details>
          })}
          <div className="sticky bottom-0 bg-slate-50 dark:bg-slate-900 py-2 space-y-2">
            <p className="font-semibold text-center" aria-live="polite">{difference===0?'Tutarlar dengede':(selected.length?'Seçimlerden sonra ':'')+(difference>0?'Uygulamada fazla · ':'Uygulamada eksik · ')+money(Math.abs(difference))}</p>
            <button className={primary+' w-full'} disabled={busy||local||!selected.length} onClick={()=>run(()=>save())}>Seçilenleri uygula ({selected.length})</button>
          </div>
        </>}
      </div>
      {mode==='chat' && <form className="flex shrink-0 gap-2 border-t border-slate-200 bg-white p-3 sm:p-4 dark:border-slate-700 dark:bg-slate-800"
        onSubmit={e=>{e.preventDefault();if(question.trim()&&!busy) run(chat)}}>
        <input ref={composer} className={input+' text-base! focus:outline-indigo-500'} aria-label="Mesaj" value={busy?'':question} maxLength={1200} readOnly={busy}
          onChange={e=>setQuestion(e.target.value)} placeholder={busy?'Yanıt hazırlanıyor…':'Mesajını yaz…'}/>
        <button className={primary} disabled={!question.trim()||busy} aria-label="Gönder"><Send size={20}/></button>
      </form>}
    </dialog>
  </>
}
