import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { schemas } from '../models/index.js'
import { naturalBonuses, promoneBets } from '../models/super-ability.model.js'
import { applySuperAbilityProgression, resolvePromoneBet } from '../services/super-ability.service.js'
import { saveRecord } from '../services/record.service.js'

const template = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
function character(nex = 5, affinity = 'inteligence') {
  const data = structuredClone(template)
  data.habilities['super-ability-affinity'] = affinity
  data.habilities.extras.dossier = { nex }
  return data
}
function next(previous, nex, bets = [], resolve) {
  const data = structuredClone(previous)
  data.habilities.extras.dossier.nex = nex
  return applySuperAbilityProgression(data, previous, bets, resolve ? { resolve } : {})
}

test('limites de sucesso são 60% e 25%, com os ganhos especificados para cada afinidade', () => {
  for (const [affinity, favored, other] of [['inteligence', 'field', 'capacity'], ['wisdom', 'capacity', 'field']]) {
    const success = resolvePromoneBet(favored, affinity, () => 60)
    assert.equal(success.chance, 60)
    assert.equal(success.success, true)
    assert.equal(success[favored === 'field' ? 'fieldGain' : 'capacityGain'], 4)
    assert.equal(success[other === 'field' ? 'fieldGain' : 'capacityGain'], 0)
    const lowSuccess = resolvePromoneBet(other, affinity, () => 25)
    assert.equal(lowSuccess.chance, 25)
    assert.equal(lowSuccess.success, true)
    assert.equal(lowSuccess[other === 'field' ? 'fieldGain' : 'capacityGain'], 5)
    for (const [target, roll] of [[favored, 61], [other, 26]]) {
      const failure = resolvePromoneBet(target, affinity, () => roll)
      assert.equal(failure.success, false)
      assert.equal(failure[target === 'field' ? 'fieldGain' : 'capacityGain'], 2)
      assert.equal(failure[target === 'field' ? 'capacityGain' : 'fieldGain'], 1)
    }
  }
  assert.deepEqual(resolvePromoneBet('none', undefined, () => { throw new Error('Não deve sortear') }), {
    target: 'none', chance: 0, roll: null, success: null, fieldGain: 0, capacityGain: 0,
  })
})

test('bônus de 5 e 15 pontos se combinam sem confundir Inteligência com Intelecto', () => {
  assert.deepEqual(naturalBonuses({ inteligence: 4, wisdom: 4 }), { intelect: 0, willing: 0 })
  assert.deepEqual(naturalBonuses({ inteligence: 5, wisdom: 0 }), { intelect: 1, willing: 0 })
  assert.deepEqual(naturalBonuses({ inteligence: 15, wisdom: 0 }), { intelect: 3, willing: 1 })
  assert.deepEqual(naturalBonuses({ inteligence: 0, wisdom: 15 }), { intelect: 1, willing: 3 })
  assert.deepEqual(naturalBonuses({ inteligence: 15, wisdom: 15 }), { intelect: 4, willing: 4 })
  assert.deepEqual(naturalBonuses({ inteligence: 30, wisdom: 30 }), { intelect: 8, willing: 8 })
})

test('cada passo de NEX acrescenta um ponto a ambas, cruza limiares e reverte sem duplicação', () => {
  const initial = character()
  initial.habilities.naturals.inteligence = 4
  initial.habilities.naturals.wisdom = 4
  const created = applySuperAbilityProgression(initial)
  const up = next(created, 10)
  assert.equal(up.habilities.naturals.inteligence, 5)
  assert.equal(up.habilities.naturals.wisdom, 5)
  assert.equal(up.habilities.main.intelect, 3)
  assert.equal(up.habilities.main.willing, 3)
  const high = next(up, 60)
  assert.equal(high.habilities.naturals.inteligence, 15)
  assert.equal(high.habilities.naturals.wisdom, 15)
  assert.equal(high.habilities.main.intelect, 6)
  assert.equal(high.habilities.main.willing, 6)
  assert.deepEqual(next(high, 60), high)
  const down = next(high, 5)
  assert.deepEqual(down.habilities.naturals, created.habilities.naturals)
  assert.deepEqual(down.habilities.main, created.habilities.main)
})

test('uma aposta é resolvida uma vez; baixar e restaurar NEX recupera resultados sem novo sorteio', () => {
  let count = 0
  const resolve = (target, affinity) => { count++; return resolvePromoneBet(target, affinity, () => 1) }
  const initial = applySuperAbilityProgression(character())
  const up = next(initial, 15, [{ nex: 10, target: 'field' }, { nex: 15, target: 'capacity' }], resolve)
  assert.equal(count, 2)
  assert.equal(up.atributes['promone-field'], 4)
  assert.equal(up.atributes['promone-capacity'], 5)
  const repeated = next(up, 15, [{ nex: 10, target: 'field' }], resolve)
  assert.equal(count, 2)
  assert.deepEqual(repeated, up)
  const down = next(up, 5, [], resolve)
  assert.equal(down.atributes['promone-field'], 0)
  assert.equal(down.atributes['promone-capacity'], 0)
  const restored = next(down, 15, [{ nex: 10, target: 'field' }, { nex: 15, target: 'capacity' }], resolve)
  assert.equal(count, 2)
  assert.deepEqual(restored, up)
  assert.throws(() => next(up, 15, [{ nex: 10, target: 'capacity' }], resolve), { status: 409 })
})

test('perda concede 2 no escolhido e 1 no outro; não apostar registra zero e permite escolher depois em outro marco', () => {
  const initial = applySuperAbilityProgression(character())
  const up = next(initial, 15, [{ nex: 10, target: 'capacity' }, { nex: 15, target: 'none' }],
    (target, affinity) => resolvePromoneBet(target, affinity, () => 100))
  assert.equal(up.atributes['promone-field'], 1)
  assert.equal(up.atributes['promone-capacity'], 2)
  assert.equal(up.habilities.extras.dossier.superProgression.rolls.length, 2)
  assert.throws(() => next(up, 15, [{ nex: 15, target: 'field' }]), { status: 409 })
  const future = next(up, 20)
  assert.equal(future.habilities.extras.dossier.superProgression.rolls.length, 2)
  const later = next(future, 20, [{ nex: 20, target: 'field' }], (target, affinity) => resolvePromoneBet(target, affinity, () => 1))
  assert.equal(later.atributes['promone-field'], 5)
})

test('cliente não altera histórico, resultados ou valores ganhos; afinidade e marcos são validados', () => {
  const initial = applySuperAbilityProgression(character())
  const up = next(initial, 10, [{ nex: 10, target: 'field' }], (target, affinity) => resolvePromoneBet(target, affinity, () => 1))
  const forged = structuredClone(up)
  forged.atributes['promone-field'] = 900
  forged.habilities.extras.dossier.superProgression = { baselineNex: 0, rolls: [] }
  const saved = applySuperAbilityProgression(forged, up)
  assert.equal(saved.atributes['promone-field'], 4)
  assert.deepEqual(saved.habilities.extras.dossier.superProgression, up.habilities.extras.dossier.superProgression)
  const changed = structuredClone(up); changed.habilities['super-ability-affinity'] = 'wisdom'
  assert.throws(() => applySuperAbilityProgression(changed, up), { status: 422 })
  for (const bets of [[{ nex: 5, target: 'field' }], [{ nex: 15, target: 'capacity' }]])
    assert.throws(() => next(initial, 10, bets), { status: 422 })
  const noAffinity = character(); delete noAffinity.habilities['super-ability-affinity']
  const legacy = applySuperAbilityProgression(noAffinity)
  assert.throws(() => next(legacy, 10, [{ nex: 10, target: 'field' }]), { status: 422 })
})

test('fichas antigas preservam atributos e ganham uma base de progressão na primeira atualização', () => {
  const legacy = character(50); delete legacy.habilities['super-ability-affinity']
  const saved = applySuperAbilityProgression(structuredClone(legacy), legacy)
  assert.deepEqual(saved.habilities.naturals, legacy.habilities.naturals)
  assert.deepEqual(saved.habilities.main, legacy.habilities.main)
  assert.equal(saved.habilities.extras.dossier.superProgression.baselineNex, 50)
  assert.equal(saved.atributes['promone-field'], 0)
  const down = next(saved, 45)
  assert.deepEqual(down.habilities.naturals, legacy.habilities.naturals)
  const up = next(down, 55)
  assert.equal(up.habilities.naturals.inteligence, legacy.habilities.naturals.inteligence + 1)
})

test('modelo valida afinidade, pontos de promone e comandos de aposta', () => {
  const valid = character()
  valid.atributes['promone-field'] = 0
  valid.atributes['promone-capacity'] = 12
  assert.ok(schemas.agents.safeParse(valid).success)
  for (const value of [-1, 1.5, '3', Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    const data = structuredClone(valid); data.atributes['promone-field'] = value
    assert.equal(schemas.agents.safeParse(data).success, false)
  }
  const invalid = character(5, 'intelect')
  assert.equal(schemas.agents.safeParse(invalid).success, false)
  for (const bets of [[{ nex: 7, target: 'field' }], [{ nex: 10, target: 'invalid' }],
    [{ nex: 10, target: 'field' }, { nex: 10, target: 'capacity' }]]) assert.equal(promoneBets.safeParse(bets).success, false)
})

test('salvar pelo serviço persiste recursos, atributos e apostas sem reaplicar os ganhos', async () => {
  let stored
  const records = { async insertOne(document) { stored = structuredClone(document) },
    async findOne() { return structuredClone(stored) }, async updateOne(_, { $set }) { Object.assign(stored, structuredClone($set)) } }
  const db = { collection: () => records, client: { withSession: (callback) => callback({ withTransaction: (callback) => callback() }) } }
  const created = await saveRecord(db, 'a'.repeat(24), 'agents', character())
  const input = structuredClone(created.data)
  input.habilities.extras.dossier.nex = 10
  input.promoneBets = [{ nex: 10, target: 'field' }]
  const saved = await saveRecord(db, 'a'.repeat(24), 'agents', input, created._id, { expectedRevision: created.revision })
  assert.equal(saved.data.habilities.naturals.inteligence, 2)
  assert.equal(saved.data.habilities.naturals.wisdom, 2)
  assert.equal(saved.data.atributes.pv, created.data.atributes.pv + 4)
  const result = saved.data.habilities.extras.dossier.superProgression.rolls[0]
  assert.equal(saved.data.atributes['promone-field'], result.success ? 4 : 2)
  assert.equal(saved.data.atributes['promone-capacity'], result.success ? 0 : 1)
  const repeated = await saveRecord(db, 'a'.repeat(24), 'agents', { ...saved.data, promoneBets: input.promoneBets }, created._id, { expectedRevision: saved.revision })
  assert.deepEqual(repeated.data, saved.data)
})
