import { z } from 'zod'
import { obj } from './shared.js'

export const superAffinity = z.enum(['inteligence', 'wisdom'])
export const superPoints = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
export const superProgression = obj({
  baselineNex: z.number().int().min(0).max(100).multipleOf(5),
  rolls: z.array(obj({
    nex: z.number().int().min(5).max(100).multipleOf(5), target: z.enum(['field', 'capacity', 'none']),
    chance: z.union([z.literal(0), z.literal(25), z.literal(60)]),
    roll: z.number().int().min(1).max(100).nullable(), success: z.boolean().nullable(),
    fieldGain: z.number().int().min(0).max(5), capacityGain: z.number().int().min(0).max(5),
  })).max(20),
}).refine(({ baselineNex, rolls }) => rolls.every(({ nex }) => nex > baselineNex) &&
  new Set(rolls.map(({ nex }) => nex)).size === rolls.length, 'Histórico de apostas inválido.')
export const promoneBets = z.array(obj({
  nex: z.number().int().min(5).max(100).multipleOf(5),
  target: z.enum(['field', 'capacity', 'none']),
})).max(20).refine((bets) => new Set(bets.map(({ nex }) => nex)).size === bets.length, 'Escolha apenas uma aposta por marco de NEX.')

export function naturalBonuses({ inteligence, wisdom }) {
  return { intelect: Math.floor(inteligence / 5) + Math.floor(wisdom / 15),
    willing: Math.floor(wisdom / 5) + Math.floor(inteligence / 15) }
}
