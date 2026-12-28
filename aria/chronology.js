// Fictional years are author-supplied numbers, not Gregorian timestamps.
const clean = (value) => String(value ?? '').trim()
const folded = (value) => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
export function parseYear(value) {
  let source = folded(value)
  const present = /^(hoje|presente|atual|atualmente)$/.test(source)
  const approximate = /^(?:cerca de\s+|aproximadamente\s+|aprox\.?\s+|~\s*)/.test(source)
  source = source.replace(/^(?:cerca de\s+|aproximadamente\s+|aprox\.?\s+|~\s*)/, '').replace(/^ano\s+/, '')
  const year = /^[+-]?\d{1,12}$/.test(source) ? Number(source) : null
  return { year, present, approximate }
}
export function legacyInterval(data) {
  if (clean(data.fictionalEndDate)) return null
  const source = clean(data.fictionalDate)
  const pair = source.match(/^(.+?)\s+(?:a|até|ate)\s+(.+)$/i) ?? source.match(/^(.+?)\s*[–—]\s*(.+)$/) ?? source.match(/^(.+?)\s+-\s+(.+)$/)
  if (pair && parseYear(pair[1]).year !== null && (parseYear(pair[2]).year !== null || parseYear(pair[2]).present))
    return { start: clean(pair[1]), end: clean(pair[2]) }
  const before = source.match(/^(.+?)\s+(?:e|ou)\s+antes$/i)
  if (before && parseYear(before[1]).year !== null) return { start: '', end: clean(before[1]) }
  const after = source.match(/^(.+?)\s+(?:para frente|em diante|e depois)$/i)
  if (after && parseYear(after[1]).year !== null) return { start: clean(after[1]), end: '' }
  return null
}
export function timelineMetadata(data) {
  const interval = legacyInterval(data)
  const startLabel = interval?.start ?? clean(data.fictionalDate), endLabel = interval?.end ?? clean(data.fictionalEndDate)
  const start = parseYear(startLabel), end = parseYear(endLabel)
  const invalid = start.year !== null && end.year !== null && end.year < start.year
  const hasDate = !invalid && (start.year !== null || end.year !== null)
  return { version: 1, hasDate, orderYear: hasDate ? start.year ?? end.year : 0,
    startYear: start.year, endYear: end.year, startLabel, endLabel, invalid,
    openStart: start.year === null && end.year !== null,
    openEnd: start.year !== null && end.year === null && (data.kind === 'period' || !!endLabel),
    endPresent: end.present, approximate: start.approximate || end.approximate }
}
