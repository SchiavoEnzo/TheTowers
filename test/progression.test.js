import { revisionHeaders, rememberRevision } from '../test-support/revision-client.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dispatch } from '../routes/index.js'
import { handleApiError } from '../utils/errors.js'
import { progressionAbilities } from '../services/character-progression.service.js'

const user = 'a'.repeat(24)
const template = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
function agent(role = 'Combatente', nex = 5) {
  const data = structuredClone(template)
  data.class = role
  data.atributes = { level: 1, pv: 50, 'current-pv': 40, defense: 10, 'current-defense': 8,
    shield: 17.5, 'current-shield': 10, sanity: 30, 'current-sanity': 25, dp: 60, 'current-dp': 50, ammo: 12, 'current-ammo': 0 }
  data.habilities.extras.dossier = { nex, abilities: [
    { name: 'Poder da origem', description: 'Preservar', origin: 'origem' },
    { name: 'Habilidade manual', description: 'Preservar' },
  ] }
  return data
}
function fixture() {
  const rows = new Map()
  const records = {
    async insertOne(document) { rows.set(document._id, structuredClone(document)) },
    async findOne({ _id, owner, kind }) { const row = rows.get(_id); return row && row.owner === owner && row.kind === kind ? structuredClone(row) : null },
    async updateOne({ _id }, { $set }) { Object.assign(rows.get(_id), structuredClone($set)) },
  }
  const db = { collection: () => records, client: { withSession: (callback) => callback({ withTransaction: (callback) => callback() }) } }
  return { rows, async request(path, method = 'GET', body) {
    const res = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this },
      json(value) { this.body = value; return this }, end() { return this } }
    try { await dispatch(db, path.split('/'), { method, body, query: {}, headers: revisionHeaders(db, path, method, body) }, res, { user }) }
    catch (error) { handleApiError(error, res) }
    rememberRevision(db, path, res.body, body)
    return res
  } }
}
const abilityId = (name) => progressionAbilities.find((entry) => entry.name === name).id
const names = (data) => data.habilities.extras.dossier.abilities.map(({ name }) => name)

test('nível e NEX aplicam diferenças, preservam dano, revertem ganhos e não reaplicam ao salvar', async () => {
  const { request } = fixture()
  const created = await request('agents', 'POST', agent())
  assert.equal(created.statusCode, 201)
  const original = structuredClone(created.body.data)
  const path = 'agents/' + created.body._id
  const next = structuredClone(original)
  next.atributes.level = 3
  next.habilities.extras.dossier.nex = 20
  next.habilities.extras.dossier.classProgression = { classId: 'combatente', track: 'Guerreiro',
    powers: [{ nex: 15, templateId: abilityId('Golpe Pesado') }] }
  const up = await request(path, 'PUT', next)
  assert.equal(up.statusCode, 200)
  assert.deepEqual(up.body.data.atributes, { level: 3, pv: 66, 'current-pv': 56, defense: 12, 'current-defense': 10,
    shield: 21, 'current-shield': 13.5, sanity: 39, 'current-sanity': 34, dp: 78, 'current-dp': 68, ammo: 12, 'current-ammo': 0,
    'promone-field': 0, 'promone-capacity': 0 })
  for (const name of ['Ataque Especial', 'Técnica Letal', 'Golpe Pesado', 'Aumento de Atributo', 'Poder da origem', 'Habilidade manual'])
    assert.ok(names(up.body.data).includes(name), name)
  const again = await request(path, 'PUT', up.body.data)
  assert.deepEqual(again.body.data, up.body.data)
  const lower = structuredClone(up.body.data)
  lower.atributes.level = 1
  lower.habilities.extras.dossier.nex = 5
  const down = await request(path, 'PUT', lower)
  assert.equal(down.statusCode, 200)
  assert.deepEqual(down.body.data.atributes, original.atributes)
  assert.deepEqual(names(down.body.data), ['Poder da origem', 'Ataque Especial', 'Habilidade manual'])
  const restored = structuredClone(down.body.data)
  restored.habilities.extras.dossier.nex = 20
  const restoredResult = await request(path, 'PUT', restored)
  assert.ok(names(restoredResult.body.data).includes('Golpe Pesado'))
  assert.ok(names(restoredResult.body.data).includes('Técnica Letal'))
})

test('NEX aceita apenas 0–100 em passos de 5 e nível deve ser inteiro positivo', async () => {
  const { request } = fixture()
  for (const nex of [-5, 1, 12, 99, 105, '10', 7.5]) {
    const data = agent('Combatente', nex)
    assert.equal((await request('agents', 'POST', data)).statusCode, 422, String(nex))
  }
  for (const level of [0, -1, 1.5]) {
    const data = agent(); data.atributes.level = level
    assert.equal((await request('agents', 'POST', data)).statusCode, 422)
  }
})

test('classe personalizada só recebe recursos; habilidades automáticas saem ao trocar de classe', async () => {
  const { request } = fixture()
  const custom = agent('Investigador')
  custom.habilities.extras.dossier.futureNotes = 'Campo removido'
  const created = await request('agents', 'POST', custom)
  const next = structuredClone(created.body.data)
  next.atributes.level = 2
  next.habilities.extras.dossier.nex = 10
  const updated = await request('agents/' + created.body._id, 'PUT', next)
  assert.equal(updated.body.data.atributes.pv, 56)
  assert.equal(updated.body.data.atributes.defense, 11)
  assert.equal(updated.body.data.atributes.sanity, 33)
  assert.deepEqual(names(updated.body.data), ['Poder da origem', 'Habilidade manual'])
  assert.equal(updated.body.data.habilities.extras.dossier.futureNotes, undefined)
  const standard = await request('agents', 'POST', agent('Combatente', 40))
  const changed = { ...standard.body.data, class: 'Classe da campanha' }
  const changedResult = await request('agents/' + standard.body._id, 'PUT', changed)
  assert.deepEqual(names(changedResult.body.data), ['Poder da origem', 'Habilidade manual'])
  const namedCustom = agent('Combatente', 40)
  namedCustom.habilities.extras.dossier.classPreset = null
  const namedResult = await request('agents', 'POST', namedCustom)
  assert.deepEqual(names(namedResult.body.data), ['Poder da origem', 'Habilidade manual'])
})

test('trilhas concedem apenas seus próprios marcos e poderes opcionais exigem escolhas válidas', async () => {
  const { request } = fixture()
  const data = agent('Combatente', 40)
  data.habilities.extras.dossier.classProgression = { classId: 'combatente', track: 'Guerreiro', powers: [] }
  const created = await request('agents', 'POST', data)
  assert.ok(names(created.body.data).includes('Revidar'))
  assert.ok(!names(created.body.data).includes('Ataque Extra'))
  assert.ok(!names(created.body.data).includes('Golpe Pesado'))
  for (const powers of [
    [{ nex: 15, templateId: abilityId('Hacker') }],
    [{ nex: 15, templateId: abilityId('Segurar o Gatilho') }],
    [{ nex: 15, templateId: abilityId('Técnica Letal') }],
    [{ nex: 15, templateId: abilityId('Golpe Pesado') }, { nex: 30, templateId: abilityId('Golpe Pesado') }],
    [{ nex: 15, templateId: abilityId('Transcender') }],
  ]) {
    const invalid = structuredClone(data)
    invalid.habilities.extras.dossier.classProgression.powers = powers
    assert.equal((await request('agents', 'POST', invalid)).statusCode, 422)
  }
  const repeated = structuredClone(data)
  repeated.habilities.extras.dossier.classProgression.powers = [
    { nex: 15, templateId: abilityId('Transcender'), choice: 'Primeiro poder' },
    { nex: 30, templateId: abilityId('Transcender'), choice: 'Segundo poder' },
  ]
  assert.equal((await request('agents', 'POST', repeated)).statusCode, 201)
})

test('habilidades de NEX 99 são liberadas em 100 e Versatilidade permite outra trilha em 50', async () => {
  const { request } = fixture()
  const data = agent('Combatente', 95)
  data.habilities.extras.dossier.classProgression = { classId: 'combatente', track: 'Guerreiro',
    powers: [{ nex: 50, templateId: abilityId('A Favorita'), choice: 'Katana' }] }
  const created = await request('agents', 'POST', data)
  assert.ok(names(created.body.data).includes('A Favorita'))
  assert.ok(!names(created.body.data).includes('Potência Máxima'))
  const next = structuredClone(created.body.data)
  next.habilities.extras.dossier.nex = 100
  const final = await request('agents/' + created.body._id, 'PUT', next)
  assert.equal(final.statusCode, 200)
  assert.ok(names(final.body.data).includes('Potência Máxima'))
})

test('Perito conserva suas especialidades e o catálogo de progressão está disponível', async () => {
  const { request } = fixture()
  const data = agent('Especialista', 5)
  data.habilities.extras.dossier.abilities.push({ name: 'Perito', description: 'Antiga', specialties: ['science', 'medicine'] })
  const created = await request('agents', 'POST', data)
  const next = structuredClone(created.body.data)
  next.habilities.extras.dossier.nex = 40
  const updated = await request('agents/' + created.body._id, 'PUT', next)
  assert.equal(updated.statusCode, 200)
  assert.deepEqual(updated.body.data.habilities.extras.dossier.abilities.find(({ name }) => name === 'Perito').specialties, ['science', 'medicine'])
  assert.ok(names(updated.body.data).includes('Engenhosidade'))
  assert.equal((await request('agent-progression')).body.abilities.length, 104)
})

test('habilidade manual com nome igual ao de uma habilidade de classe é preservada', async () => {
  const { request } = fixture()
  const data = agent('Combatente', 5)
  const custom = { name: 'Ataque Especial', description: 'Regra personalizada desta campanha' }
  data.habilities.extras.dossier.abilities.push(custom)
  const created = await request('agents', 'POST', data)
  const changed = { ...created.body.data, class: 'Classe personalizada' }
  const saved = await request('agents/' + created.body._id, 'PUT', changed)
  assert.ok(saved.body.data.habilities.extras.dossier.abilities.some((entry) => entry.name === custom.name && entry.description === custom.description && !entry.progression))
})

test('habilidade completa importada mantém seus campos mesmo quando coincide com uma habilidade de classe antiga', async () => {
  const { request } = fixture()
  const created = await request('agents', 'POST', agent('Combatente', 5))
  const copy = structuredClone(created.body.data)
  const imported = { name: 'Ataque Especial', description: 'Ao atacar, gaste 2 PE para somar +5 ao teste de ataque ou ao dano.',
    category: 'ability', extras: { rules: { type: 'class', classes: ['combatente'], minNex: 5, peCost: '2 PE' },
      source: { type: 'community' } } }
  copy.habilities.extras.dossier.abilities.push(imported)
  const saved = await request('agents/' + created.body._id, 'PUT', copy)
  assert.equal(saved.statusCode, 200)
  const abilities = saved.body.data.habilities.extras.dossier.abilities
  assert.deepEqual(abilities.find(({ category }) => category === 'ability'), imported)
  assert.ok(abilities.some(({ name, progression }) => name === imported.name && progression))
})

test('edição de habilidade automática pertence à ficha e reaparece ao restaurar o NEX', async () => {
  const { request } = fixture()
  const data = agent('Especialista', 5)
  data.habilities.extras.dossier.abilities.push({ name: 'Perito', description: 'Antiga', specialties: ['science', 'medicine'] })
  const first = await request('agents', 'POST', data)
  const second = await request('agents', 'POST', data)
  const path = `agents/${first.body._id}`
  const saved = structuredClone(first.body.data)
  const { progression, specialties } = saved.habilities.extras.dossier.abilities.find(({ name }) => name === 'Perito')
  const key = `${progression.classId}:${progression.templateId}:${progression.nex}`
  const override = { name: 'Perito da Torre', description: 'Descrição individual', specialties, extras: { rules: { peCost: '1 PE' } } }
  saved.habilities.extras.dossier.abilityOverrides = { [key]: override }
  const edited = await request(path, 'PUT', saved)
  assert.equal(edited.statusCode, 200)
  assert.deepEqual(edited.body.data.habilities.extras.dossier.abilities.find(({ name }) => name === override.name),
    { ...override, category: 'ability', progression })
  assert.ok(names((await request(`agents/${second.body._id}`)).body.data).includes('Perito'))
  edited.body.data.habilities.extras.dossier.nex = 0
  const lowered = await request(path, 'PUT', edited.body.data)
  assert.ok(!names(lowered.body.data).includes(override.name))
  lowered.body.data.habilities.extras.dossier.nex = 5
  const restored = await request(path, 'PUT', lowered.body.data)
  assert.deepEqual(restored.body.data.habilities.extras.dossier.abilities.find(({ name }) => name === override.name),
    { ...override, category: 'ability', progression })
})
