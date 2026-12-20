import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

import { getMonthlyBudget } from '../_shared/monthlyBudget.js'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    const supabase = createClient(supabaseUrl, supabaseKey)

    const { year, month } = Object.fromEntries(new Intl.DateTimeFormat('en', {
      timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit',
    }).formatToParts(new Date()).map(part => [part.type, part.value]))
    const currentMonth = `${year}-${month}`

    // Bütün aileleri çek
    const { data: families, error: famErr } = await supabase.from('families').select('id, name')
    if (famErr) throw famErr

    let totalNotificationsSent = 0;

    for (const family of families) {
      const familyId = family.id

      // Ailenin sanal kullanıcılarını (bütçe sahiplerini) çek
      const { data: users } = await supabase.from('users').select('id, name').eq('family_id', familyId).neq('status', 0)
      if (!users || users.length === 0) continue

      // Ailenin limitlerini çek
      const { data: limits } = await supabase.from('user_limits').select('user_id, limit_amount').eq('family_id', familyId)
      if (!limits || limits.length === 0) continue

      const { data: accounts, error: accountsError } = await supabase.from('accounts')
        .select('id, user_id, status').eq('family_id', familyId)
      if (accountsError) throw accountsError

      const transactions = []
      const pageSize = 500
      let lastId: string | undefined
      while (true) {
        let query = supabase.from('transactions')
          .select('id, account_id, amount, date, status, type')
          .eq('family_id', familyId)
          .like('date', `${currentMonth}%`)
          .order('id').limit(pageSize)
        if (lastId !== undefined) query = query.gt('id', lastId)
        const { data: page, error } = await query
        if (error) throw error
        transactions.push(...page.map(row => ({ ...row, accountId: row.account_id })))
        if (page.length < pageSize) break
        lastId = page[page.length - 1].id
      }

      const budgetAccounts = accounts.map(row => ({ ...row, userId: row.user_id }))

      // Her kullanıcının limit hesaplamasını yap
      let summaryTextParts = []

      for (const user of users) {
        const userLimit = limits.find((l: any) => l.user_id === user.id)?.limit_amount || 0
        if (userLimit <= 0) continue // Limiti olmayanları atla

        const { remaining } = getMonthlyBudget({
          accounts: budgetAccounts,
          transactions,
          userId: user.id,
          month: currentMonth,
          limit: userLimit,
        })

        // Formatla (Örn: 5.000 ₺)
        const formatter = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 })
        summaryTextParts.push(`${user.name}: ${formatter.format(remaining)} kaldı`)
      }

      if (summaryTextParts.length === 0) continue

      const messageBody = summaryTextParts.join('\n')
      const title = "Aylık Limit Hatırlatması 📊"

      // Ailedeki token'ları bul
      const { data: profiles } = await supabase
        .from('profiles')
        .select('fcm_token')
        .eq('family_id', familyId)
        .not('fcm_token', 'is', null)

      if (!profiles || profiles.length === 0) continue

      const tokens = [...new Set(profiles.map((p: any) => p.fcm_token))]
      
      // Bildirimleri gönder
      const serviceAccount = JSON.parse(Deno.env.get('FIREBASE_SERVICE_ACCOUNT') || '{}')
      const accessToken = await getGoogleAccessToken(serviceAccount)

      for (const token of tokens) {
        await sendFCMNotification(token as string, title, messageBody, accessToken, serviceAccount.project_id)
        totalNotificationsSent++;
      }
    }

    return new Response(JSON.stringify({ success: true, message: `Toplam ${totalNotificationsSent} bildirim gönderildi.` }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 200,
    })

  } catch (error: any) {
    console.error("Limit cron error:", error)
    return new Response(JSON.stringify({ error: error.message }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    })
  }
})

async function getGoogleAccessToken(serviceAccount: any) {
  const header = b64(JSON.stringify({ alg: "RS256", typ: "JWT" }))
  const iat = Math.floor(Date.now() / 1000)
  const exp = iat + 3600
  const claim = b64(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/cloud-platform",
    aud: serviceAccount.token_uri,
    exp,
    iat
  }))
  const msg = `${header}.${claim}`
  const signature = await crypto.subtle.importKey("pkcs8", pemToBinary(serviceAccount.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"])
    .then(key => crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(msg)))
  return await (await fetch(serviceAccount.token_uri, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${msg}.${b64(new Uint8Array(signature))}` })).json().then((d: any) => d.access_token)
}

async function sendFCMNotification(token: string, title: string, body: string, accessToken: string, projectId: string) {
  return await (await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
    method: 'POST', headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: { token, notification: { title, body }, webpush: { fcm_options: { link: "https://ai-ekonomi.netlify.app" } } } })
  })).json()
}

function b64(str: any) {
  const binary = typeof str === 'string' ? new TextEncoder().encode(str) : str
  return btoa(String.fromCharCode(...binary)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "")
}

function pemToBinary(pem: string) {
  return Uint8Array.from(atob(pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\n/g, "")), c => c.charCodeAt(0))
}
