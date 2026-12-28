const serviceLogos = [
  ['netflix.ico', /\bnetflix\b/],
  ['spotify.png', /\bspotify(?:ab|premium)?\b/],
  ['youtube.png', /\b(?:you[ ._-]*tube(?:premium|music(?:premium)?|tv)?|yt[ ._-]*premium)\b/],
  ['icloud.ico', /\bi[ ._-]*cloud(?:plus|storage)?\b/],
  ['linkedin.ico', /\blinked[ ._-]*in(?:premium|learning)?\b/],
  ['amazon.ico', /\b(?:amazon(?:prime|music|video)?|prime[ ._-]*video)\b/],
  ['trendyol.png', /\btrendyol(?:plus)?\b/],
  ['hepsiburada.ico', /\bhepsi[ ._-]*burada(?:premium)?\b/],
  ['chatgpt.png', /\bchat[ ._-]*gpt(?:plus|pro|team|business)?\b/],
  ['disney-plus.png', /\bdisney[ ._-]*(?:plus\b|\+(?![+\w]))/],
  ['apple-music.png', /\bapple[ ._-]*music\b/],
  ['google-one.png', /\bgoogle[ ._*-]*one\b/],
  ['microsoft-365.png', /\b(?:(?:microsoft|office)[ ._-]*365|m365[ ._-]+(?:basic|personal|family|business))\b/],
  ['playstation-plus.png', /\b(?:play[ ._-]*station|ps)[ ._-]*(?:plus\b|\+(?![+\w]))/]
]

export const paymentLogoPaths = serviceLogos.map(([file]) => '/logos/' + file)

export function getPaymentLogo(description) {
  const name = String(description ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('ı', 'i')
  const matches = serviceLogos.filter(([, pattern]) => pattern.test(name))
  return matches.length === 1 ? `/logos/${matches[0][0]}` : null
}
