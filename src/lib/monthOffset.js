export function monthOffset(key, offset) {
  const [year, month] = key.split('-').map(Number)
  const date = new Date(year, month - 1 + offset, 1)
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0')
}
