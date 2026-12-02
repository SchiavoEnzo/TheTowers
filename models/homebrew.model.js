import { z } from 'zod'
import { obj, description, extras } from './shared.js'
import { ritualFields, validateRitualDice } from './ritual.model.js'

const common = { ...description, extras }

export const homebrews = z.discriminatedUnion('category', [obj({
  ...common,
  category: z.enum(['threat', 'ability', 'item']),
}), obj({
  ...common,
  category: z.literal('ritual'),
  ...ritualFields,
}).superRefine(validateRitualDice)])
