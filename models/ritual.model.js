import { z } from 'zod'
import { num, str } from './shared.js'

const text = z.string().trim().max(8192).default('')
const quantity = num.int().nonnegative().default(0)

export const ritualFields = {
  elements: z.array(str).max(50).default([]),
  area: text,
  circle: quantity,
  execution: text,
  range: text,
  effect: text,
  resistances: text,
  baseDice: quantity,
  maxFinalDice: quantity,
}

export function validateRitualDice(value, context) {
  if (value.maxFinalDice < value.baseDice) context.addIssue({
    code: 'custom', path: ['maxFinalDice'],
    message: 'O máximo final de dados deve ser maior ou igual aos dados base.',
  })
}

// Existing dossier entries may contain extra properties owned by other features.
export const ritualEntry = z.object({ name: str, description: text, ...ritualFields })
  .passthrough().superRefine(validateRitualDice)
