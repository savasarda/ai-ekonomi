import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { getPaymentLogo } from '../src/lib/paymentLogos.js'

const services = {
  'icloud.ico': ['İCloud', 'I CLOUD +', 'Apple iCloud+', 'iCloudPlus 50 GB'],
  'linkedin.ico': ['Linkedin', 'LinkedIn Premium', 'Linked In Learning', 'LINKEDINPREMIUM'],
  'youtube.png': ['Youtube', 'YouTube Premium', 'GOOGLE *YOUTUBEPREMIUM', 'You Tube Music', 'YT Premium'],
  'spotify.png': ['Spotify', 'SPOTIFY AB', 'SpotifyPremium'],
  'netflix.ico': ['Netflix', 'NETFLIX.COM'],
  'amazon.ico': ['Amazon Prime', 'Prime Video', 'AMAZONPRIME'],
  'trendyol.png': ['Trendyol', 'Trendyol Plus', 'TRENDYOLPLUS', 'TRENDYOL.COM'],
  'hepsiburada.ico': ['Hepsiburada', 'Hepsi Burada Premium', 'HEPSIBURADA.COM', 'HepsiburadaPremium'],
  'chatgpt.png': ['ChatGPT', 'Chat GPT Plus', 'CHATGPTBUSINESS'],
  'disney-plus.png': ['Disney+', 'Disney Plus Premium', 'DISNEYPLUS.COM', 'Disney +'],
  'apple-music.png': ['Apple Music', 'Apple-Music Family', 'APPLEMUSIC', 'APPLE*APPLE MUSIC'],
  'google-one.png': ['Google One', 'Google-One', 'GOOGLE*ONE', 'GOOGLE *Google One'],
  'microsoft-365.png': ['Microsoft 365', 'Microsoft365 Personal', 'Office 365', 'M365 Family'],
  'playstation-plus.png': ['PlayStation Plus', 'PS Plus Extra', 'PS+ Deluxe', 'Play Station Plus', 'PLAYSTATIONPLUS']
}

for (const [asset, examples] of Object.entries(services)) {
  test(`uses a bundled logo for ${examples[0]} and its supported variants`, () => {
    const bytes = readFileSync(new URL(`../public/logos/${asset}`, import.meta.url))
    const signature = asset.endsWith('.ico') ? '00000100' : '89504e47'
    assert.equal(bytes.subarray(0, 4).toString('hex'), signature)
    for (const name of examples) assert.equal(getPaymentLogo(name), `/logos/${asset}`, name)
  })
}

test('does not guess a logo for ambiguous, unrelated or missing names', () => {
  for (const name of [
    'APPLE.COM/BILL', 'Apple One', 'Apple TV+', 'Prime', 'Cloud Backup', 'OpenAI API',
    'Disney Store', 'Disneyland', 'Google Drive', 'Google OneDrive', 'Microsoft',
    'Microsoft Copilot', 'M365 scooter', 'PlayStation Store', 'PSN', 'PS5', 'Hepsipay', 'HepsiburadaX',
    'Spotifyx', 'MyNetflix', 'LinkedIncredible', 'Amazon Prime / Netflix',
    'Spotify ile YouTube', 'Apple Music ve iCloud+', '', null
  ]) assert.equal(getPaymentLogo(name), null, name)
})
