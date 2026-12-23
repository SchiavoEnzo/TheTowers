import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { rollD20 } from '../utils/dice.js'
import { createRoll } from '../services/campaign.service.js'
import { characterFromAgent, initialWorld, prepareRound } from '../architect/engine.js'
import { validateNarrative } from '../architect/schemas.js'
import { architectDatabase } from '../test-support/architect-database.js'

const user = 'a'.repeat(24), agentId = 'b'.repeat(24), campaignId = 'c'.repeat(24)
const template = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
const agent = () => ({ _id: agentId, owner: user, kind: 'agents', data: structuredClone(template) })
const sequence = (...faces) => (sides) => { assert.equal(sides, 20); assert.ok(faces.length); return faces.shift() }

test('atributo 3 rola exatamente três d20, conserva todos e usa somente o maior sem bônus', () => {
  assert.deepEqual(rollD20(3, { pool: true, randomDie: sequence(3, 19, 8) }),
    { dice: [3, 19, 8], die: 19, bonus: 0, total: 19, selection: 'highest' })
  for (const value of [0, -1]) assert.equal(rollD20(value, { pool: true, randomDie: sequence(7) }).total, 7)
  for (const value of [NaN, Infinity, 1.5, 51]) assert.throws(() => rollD20(value, { pool: true }), { status: 422 })
  assert.equal(rollD20(50, { pool: true, randomDie: () => 10 }).dice.length, 50)
})

test('mesa persiste pools dos cinco atributos sem alterar naturais, perícias ou ataques', async () => {
  const record = agent(), before = structuredClone(record.data)
  for (const key of Object.keys(record.data.habilities.main)) record.data.habilities.main[key] = 2
  const f = architectDatabase({ records: [record, { _id: campaignId, owner: user, kind: 'campaigns', data: { users: [agentId] } }] })
  for (const key of Object.keys(record.data.habilities.main)) {
    const event = await createRoll(f.db, user, campaignId, { agent: agentId, group: 'main', key })
    assert.equal(event.dice.length, 2); assert.equal(event.bonus, 0)
    assert.equal(event.total, Math.max(...event.dice))
    assert.ok(event.dice.every((die) => Number.isInteger(die) && die >= 1 && die <= 20))
  }
  for (const [group, keys] of [['naturals', ['inteligence', 'wisdom', 'existance']], ['lasts', ['fight']], ['attack', ['fight']]]) {
    for (const key of keys) {
      const event = await createRoll(f.db, user, campaignId, { agent: agentId, group, key })
      assert.equal(event.dice.length, 1)
      assert.equal(event.bonus, record.data.habilities[group === 'attack' ? 'lasts' : group][key])
      assert.equal(event.total, event.die + event.bonus)
    }
  }
  assert.equal(f.state.events.length, 10)
  assert.deepEqual(record.data.habilities.naturals, before.habilities.naturals)
})

test('Arquiteto usa o maior d20 para sucesso e crítico; perícias e naturais continuam somando bônus', () => {
  const character = characterFromAgent(agent())
  character.attributes.strengh = 3; character.skills.fight = 5
  character.naturals = { inteligence: 2, wisdom: 3, existance: 4 }
  const session = { characters: [character], world: initialWorld(), settings: { difficulty: 2 }, round: 1 }
  const run = (skill, die) => prepareRound(session, [{ user, text: 'Teste', kind: 'check', skill }], die).outcomes[0].check
  const result = run('strengh', sequence(1, 18, 7))
  assert.deepEqual(result.dice, [1, 18, 7]); assert.equal(result.total, 18); assert.equal(result.success, true)
  assert.equal(run('strengh', sequence(1, 20, 7)).die, 20)
  assert.equal(run('strengh', sequence(1, 1, 1)).success, false)
  for (const [key, bonus] of Object.entries({ ...character.naturals, fight: 5 })) {
    const result = run(key, sequence(10))
    assert.deepEqual(result.dice, [10]); assert.equal(result.bonus, bonus); assert.equal(result.total, 10 + bonus)
  }
  assert.equal(character.attributes.strengh, 3)
})

test('sugestões de teste aceitam atributos cadastrados e rejeitam chaves inexistentes', () => {
  const session = { characters: [characterFromAgent(agent())] }
  const output = { narration: 'Uma porta bloqueia o caminho.', npcDialogues: [], proposedStateChanges: [], combatEvents: [],
    relationshipUpdates: [], questUpdates: [], memoryUpdates: [], privateEvents: [], nextActions: [], roundStatus: 'continue',
    requiredChecks: [{ agent: agentId, skill: 'strengh', reason: 'Abrir a porta.' }] }
  assert.equal(validateNarrative(output, session).requiredChecks[0].skill, 'strengh')
  output.requiredChecks[0].skill = 'atributo-inexistente'
  assert.throws(() => validateNarrative(output, session), /Teste de habilidade inválido/)
})
