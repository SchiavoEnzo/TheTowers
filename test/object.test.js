import { revisionHeaders, rememberRevision } from '../test-support/revision-client.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { schemas } from '../models/index.js'
import { dispatch } from '../routes/index.js'
import { handleApiError } from '../utils/errors.js'

const input = {
  category: 'VII', weight: 1.5,
  caractheristics: { name: 'Lanterna', desc: 'Ilumina o caminho', age: '2 anos', formation: 'Metal',
    origin: 'Torre', personality: 'Instável', history: 'Encontrada nas ruínas' },
  atributes: { status: 'Intacta', level: 0, dp: -1, sanity: 2.5, pv: 10,
    damage: { physical: 0, mental: 2, ethereal: 3, type: 'Luz', desc: 'Dano da luz' },
    benefits: { desc: 'Iluminação', status: 'Ativo' } },
}
const user = 'a'.repeat(24), other = 'b'.repeat(24)

test('modelo base de objetos preserva todos os campos e aceita atributos opcionais ausentes', () => {
  assert.deepEqual(schemas.objects.parse(input), input)
  const minimal = { category: 'I', weight: 0, caractheristics: { name: 'Pedra', desc: 'Pedra comum', age: 'Antiga', formation: 'Natural' },
    atributes: { status: 'Intacta', benefits: { desc: 'Nenhum', status: 'Inativo' } } }
  assert.deepEqual(schemas.objects.parse(minimal), minimal)
  for (const path of [['category'], ['weight'], ['caractheristics', 'name'], ['caractheristics', 'desc'], ['caractheristics', 'age'],
    ['caractheristics', 'formation'], ['atributes', 'status'], ['atributes', 'benefits', 'desc'], ['atributes', 'benefits', 'status']]) {
    const invalid = structuredClone(input)
    const target = path.slice(0, -1).reduce((value, key) => value[key], invalid)
    delete target[path.at(-1)]
    assert.equal(schemas.objects.safeParse(invalid).success, false, path.join('.'))
  }
  for (const value of ['2d6', NaN, Infinity]) {
    const invalid = structuredClone(input)
    invalid.atributes.damage.physical = value
    assert.equal(schemas.objects.safeParse(invalid).success, false)
  }
  assert.equal(schemas.objects.safeParse({ ...input, category: 'VIII' }).success, false)
  assert.equal(schemas.objects.safeParse({ ...input, weight: -1 }).success, false)
})

test('fichas validam objetos completos e preservam notas de inventário legadas e extras', () => {
  const agent = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
  const entry = { ...input, name: input.caractheristics.name, description: input.caractheristics.desc, custom: true }
  for (const schema of [schemas.beings, schemas.agents, schemas.threats]) {
    const { class: role, ...data } = structuredClone(agent)
    if (schema === schemas.agents) data.class = role
    if (schema === schemas.threats) data.vd = 80
    assert.equal(schema.parse({ ...data, space: 5.5 }).space, 5.5)
    assert.equal(schema.safeParse({ ...data, space: -1 }).success, false)
    data.habilities.extras = { custom: 'preservar', dossier: { inventory: [structuredClone(entry), { name: 'Antigo', description: 'Nota' }] } }
    assert.deepEqual(schema.parse(data).habilities.extras, data.habilities.extras)
    data.habilities.extras.dossier.inventory[0].atributes.damage.physical = '2d6'
    const invalid = schema.safeParse(data)
    assert.equal(invalid.success, false)
    assert.deepEqual(invalid.error.issues[0].path, ['habilities', 'extras', 'dossier', 'inventory', 0, 'atributes', 'damage', 'physical'])
  }
})

test('controller de objetos executa CRUD e impede acesso alheio e exclusão de objetos vinculados', async () => {
  let stored, linked = false
  const own = (filter) => stored && filter.kind === 'objects' && filter.owner === stored.owner && filter._id === stored._id
  const records = {
    async insertOne(document) { stored = structuredClone(document) },
    async findOne(filter) { return filter.$or ? linked ? { _id: other } : null : own(filter) ? structuredClone(stored) : null },
    async updateOne(filter, update) { assert.ok(own(filter)); Object.assign(stored, structuredClone(update.$set)) },
    async deleteOne(filter) { assert.ok(own(filter)); stored = null },
  }
  const db = { collection: () => records, client: { withSession: (callback) => callback({ withTransaction: (transaction) => transaction() }) } }
  async function request(path, method = 'GET', body) {
    const req = { method, body, query: {}, headers: revisionHeaders(db, path, method, body) }
    const res = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this },
      json(value) { this.body = value; return this }, end() { return this } }
    try { await dispatch(db, path.split('/'), req, res, { user }) }
    catch (error) { handleApiError(error, res) }
    rememberRevision(db, path, res.body, body)
    return res
  }
  assert.equal((await request('objects', 'POST', { name: 'Inválido' })).statusCode, 422)
  assert.equal(stored, undefined)
  const created = await request('objects', 'POST', input)
  assert.equal(created.statusCode, 201)
  assert.equal(created.body.owner, user)
  assert.deepEqual(created.body.data, input)
  const path = 'objects/' + stored._id
  assert.deepEqual((await request(path)).body.data, input)
  const edited = structuredClone(input)
  edited.caractheristics.name = 'Lanterna nova'
  edited.atributes.damage.physical = 4
  delete edited.atributes.dp
  delete edited.caractheristics.history
  assert.equal((await request(path, 'PUT', edited)).statusCode, 200)
  assert.deepEqual((await request(path)).body.data, edited)
  linked = true
  assert.equal((await request(path, 'DELETE')).statusCode, 409)
  assert.ok(stored)
  stored.owner = other
  assert.equal((await request(path)).statusCode, 404)
  assert.equal((await request(path, 'PUT', edited)).statusCode, 404)
  assert.equal((await request(path, 'DELETE')).statusCode, 404)
  stored.owner = user; linked = false
  assert.equal((await request(path, 'DELETE')).statusCode, 204)
  assert.equal((await request(path)).statusCode, 404)
})
