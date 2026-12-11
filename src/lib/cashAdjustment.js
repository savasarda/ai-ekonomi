export function cashPreview(raw, remaining, net, previous) {
  const text = raw.trim()
  const normalized = /^-?\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(text)
    ? text.replaceAll('.', '').replace(',', '.') : text.replace(',', '.')
  if (!/^-?\d+(\.\d{1,2})?$/.test(normalized)) return null
  const base = Math.round((net + previous) * 100)
  const input = Math.round(Number(normalized) * 100)
  const cash = remaining ? base - input : input
  if (!Number.isSafeInteger(cash) || cash < 0) return null
  return { cash: cash / 100, net: (base - cash) / 100 }
}
