import { randomInt } from 'node:crypto'
import { fail } from './errors.js'

// Principal attributes define the pool size; skills and naturals remain bonuses.
export function rollD20(value, { pool = false, randomDie = (sides) => randomInt(1, sides + 1) } = {}) {
  if (!Number.isFinite(value) || pool && (!Number.isInteger(value) || value > 50))
    fail(422, 'Atributos usam pontos inteiros e no máximo 50d20 por teste.')
  const count = pool ? Math.max(1, value) : 1
  const dice = Array.from({ length: count }, () => randomDie(20))
  const die = Math.max(...dice), bonus = pool ? 0 : value
  return { dice, die, bonus, total: die + bonus, selection: pool ? 'highest' : 'single' }
}
