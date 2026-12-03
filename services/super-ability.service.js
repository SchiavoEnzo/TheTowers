import { randomInt } from 'node:crypto'
import { naturalBonuses, superProgression } from '../models/super-ability.model.js'
import { fail } from '../utils/errors.js'

export const superAbilityRules = { baseChance: 25, affinityBonus: 35, favoredReward: 4, otherReward: 5,
  lossSelected: 2, lossOther: 1, naturalPointsPerStep: 1 }
const normalizedNex = (data) => Math.ceil((data?.habilities.extras.dossier?.nex ?? 0) / 5) * 5
const naturalSteps = (nex, baseline) => Math.max(0, (nex - baseline) / 5)

export function resolvePromoneBet(target, affinity, draw = () => randomInt(1, 101)) {
  if (target === 'none') return { target, chance: 0, roll: null, success: null, fieldGain: 0, capacityGain: 0 }
  if (!affinity) fail(422, 'Escolha a facilidade com super habilidade antes de apostar.')
  const favored = affinity === 'inteligence' ? 'field' : 'capacity'
  const chance = superAbilityRules.baseChance + (target === favored ? superAbilityRules.affinityBonus : 0)
  const roll = draw()
  const success = roll <= chance
  const selected = success ? target === favored ? superAbilityRules.favoredReward : superAbilityRules.otherReward : superAbilityRules.lossSelected
  const other = success ? 0 : superAbilityRules.lossOther
  return { target, chance, roll, success,
    fieldGain: target === 'field' ? selected : other,
    capacityGain: target === 'capacity' ? selected : other }
}

function activeGains(rolls, nex) {
  return rolls.filter((entry) => entry.nex <= nex).reduce((sum, entry) => ({
    field: sum.field + entry.fieldGain, capacity: sum.capacity + entry.capacityGain,
  }), { field: 0, capacity: 0 })
}

export function applySuperAbilityProgression(data, previous, bets = [], { resolve = resolvePromoneBet } = {}) {
  const nex = normalizedNex(data), previousNex = normalizedNex(previous)
  const oldState = previous?.habilities.extras.dossier?.superProgression
  const state = oldState ? superProgression.parse(oldState) : { baselineNex: previous ? previousNex : nex, rolls: [] }
  const oldAffinity = previous?.habilities['super-ability-affinity']
  const affinity = oldAffinity ?? data.habilities['super-ability-affinity']
  if (oldAffinity && data.habilities['super-ability-affinity'] && data.habilities['super-ability-affinity'] !== oldAffinity)
    fail(422, 'A facilidade com super habilidade já foi escolhida para este personagem.')
  if (affinity) data.habilities['super-ability-affinity'] = affinity

  const steps = previous ? naturalSteps(nex, state.baselineNex) - naturalSteps(previousNex, state.baselineNex) : 0
  const before = previous ? naturalBonuses(previous.habilities.naturals) : { intelect: 0, willing: 0 }
  for (const key of ['inteligence', 'wisdom']) data.habilities.naturals[key] += steps
  const after = naturalBonuses(data.habilities.naturals)
  for (const key of ['intelect', 'willing']) data.habilities.main[key] += after[key] - before[key]
  if (Object.values(data.habilities.naturals).some((value) => !Number.isFinite(value)) ||
      ['intelect', 'willing'].some((key) => !Number.isFinite(data.habilities.main[key])))
    fail(422, 'Os atributos da progressão excedem o intervalo numérico permitido.')
  if (['inteligence', 'wisdom'].some((key) => !Number.isSafeInteger(data.habilities.naturals[key]) || data.habilities.naturals[key] < 0))
    fail(422, 'A progressão deixaria Inteligência ou Sabedoria fora do intervalo permitido.')

  const beforeGains = activeGains(state.rolls, previous ? previousNex : nex)
  for (const bet of bets) {
    if (!previous || bet.nex <= state.baselineNex || bet.nex > nex)
      fail(422, 'Aposte apenas em um marco de NEX já alcançado após o início desta progressão.')
    const existing = state.rolls.find((entry) => entry.nex === bet.nex)
    if (existing) {
      if (existing.target !== bet.target) fail(409, 'A aposta deste NEX já foi resolvida e não pode ser trocada.')
      continue
    }
    state.rolls.push({ nex: bet.nex, ...resolve(bet.target, affinity) })
  }
  state.rolls.sort((a, b) => a.nex - b.nex)
  const gains = activeGains(state.rolls, nex)
  for (const [key, total] of [['promone-field', 'field'], ['promone-capacity', 'capacity']]) {
    const initial = previous ? previous.atributes[key] ?? 0 : data.atributes[key] ?? 0
    data.atributes[key] = initial + gains[total] - beforeGains[total]
    if (!Number.isSafeInteger(data.atributes[key]) || data.atributes[key] < 0) fail(422, 'Valor de promone fora do intervalo permitido.')
  }
  data.habilities.extras.dossier = { ...data.habilities.extras.dossier, superProgression: state }
  return data
}
