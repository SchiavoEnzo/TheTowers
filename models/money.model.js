import { z } from 'zod'
import { obj, optional, str, num, id } from './shared.js'

export const money = obj({ name: str, desc: optional })
export const moneyAmount = num.nonnegative().max(Number.MAX_SAFE_INTEGER)
export const moneyBalances = z.record(id, moneyAmount)
  .refine((value) => Object.keys(value).length <= 500, 'Use no máximo 500 tipos de dinheiro.')
export const moneyTarget = obj({ character: id, kind: z.enum(['beings', 'agents', 'threats']) })
const moneyCreation = z.discriminatedUnion('source', [
  obj({ source: z.literal('new'), data: money }),
  obj({ source: z.literal('public'), templateId: id }),
])
export const moneyCreations = z.array(obj({ id, creation: moneyCreation })).max(500)
  .refine((entries) => new Set(entries.map(({ id }) => id)).size === entries.length, 'IDs de moedas repetidos.')
export const moneyAssignment = moneyTarget.extend({ amount: moneyAmount, creation: moneyCreation.optional() })
