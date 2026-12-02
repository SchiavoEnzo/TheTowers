import { z } from 'zod'
import { obj, optional, str, num, id } from './shared.js'

export const money = obj({ name: str, desc: optional })
export const moneyAmount = num.nonnegative().max(Number.MAX_SAFE_INTEGER)
export const moneyBalances = z.record(id, moneyAmount)
  .refine((value) => Object.keys(value).length <= 500, 'Use no máximo 500 tipos de dinheiro.')
export const moneyTarget = obj({ character: id, kind: z.enum(['beings', 'agents', 'threats']) })
export const moneyAssignment = moneyTarget.extend({ amount: moneyAmount })
