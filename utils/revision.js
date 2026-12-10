import { fail } from './errors.js'

export const revisionOf = (record) => record.revision ?? 0

export function revisionConflict() {
  throw Object.assign(new Error('Este registro foi alterado em outra aba ou sessão. Seu rascunho não foi salvo. Compare com a versão atual antes de tentar novamente.'),
    { status: 412, code: 'REVISION_CONFLICT' })
}

export function requireRevision(value) {
  if (value === undefined) throw Object.assign(new Error('Reabra o registro antes de salvar: a versão de edição é obrigatória.'),
    { status: 428, code: 'REVISION_REQUIRED' })
  if (!Number.isSafeInteger(value) || value < 0 || value >= Number.MAX_SAFE_INTEGER)
    fail(422, 'Versão de edição inválida.')
  return value
}

export function requestRevision(req) {
  const header = req.headers?.['if-match']
  if (header === undefined) return requireRevision(undefined)
  if (typeof header !== 'string' || !/^"(0|[1-9][0-9]*)"$/.test(header))
    fail(422, 'Envie If-Match com a versão recebida, entre aspas.')
  return requireRevision(Number(header.slice(1, -1)))
}

export function checkRevision(record, expected) {
  requireRevision(expected)
  if (revisionOf(record) !== expected) revisionConflict()
}

// Existing records without metadata are version zero; no bulk migration needed.
export const revisionFilter = (revision) => revision === 0
  ? { $or: [{ revision: 0 }, { revision: { $exists: false } }] } : { revision }
