import { revisionHeaders, rememberRevision } from '../test-support/revision-client.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { schemas } from '../models/index.js'
import { dispatch } from '../routes/index.js'
import { handleApiError } from '../utils/errors.js'

const user = 'a'.repeat(24), other = 'b'.repeat(24), typeId = 'c'.repeat(24)
const first = 'd'.repeat(24), second = 'e'.repeat(24), foreign = 'f'.repeat(24)
const template = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
const type = { _id: typeId, kind: 'money', owner: user, data: { name: 'Créditos', desc: 'Moeda das torres' } }

function fixture(extra = [], templates = []) {
  const state = { docs: [structuredClone(type), ...[first, second, foreign].map((_id) => ({
    _id, kind: 'agents', owner: _id === foreign ? other : user, data: structuredClone(template),
  })), ...structuredClone(extra)] }
  const get = (value, path) => path.split('.').reduce((entry, key) => entry?.[key], value)
  function matches(doc, filter) {
    return Object.entries(filter).every(([key, value]) => {
      if (key === '$or') return value.some((part) => matches(doc, part))
      const actual = get(doc, key)
      if (value && typeof value === 'object') {
        if (Object.hasOwn(value, '$exists')) return (actual !== undefined) === value.$exists
        if (value.$in) return value.$in.includes(actual)
        if (value.$lt) return actual < value.$lt
        if (value.$regex !== undefined) return new RegExp(value.$regex, value.$options).test(actual || '')
      }
      return Array.isArray(actual) ? actual.includes(value) : actual === value
    })
  }
  const records = {
    async findOne(filter) { return structuredClone(state.docs.find((doc) => matches(doc, filter)) || null) },
    find(filter) {
      let count = Infinity
      return { sort() { return this }, limit(value) { count = value; return this }, async toArray() {
        return structuredClone(state.docs.filter((doc) => matches(doc, filter)).sort((a, b) => b._id.localeCompare(a._id)).slice(0, count))
      } }
    },
    async insertOne(doc) { state.docs.push(structuredClone(doc)) },
    async updateOne(filter, update) {
      const doc = state.docs.find((doc) => matches(doc, filter))
      if (!doc) return { matchedCount: 0 }
      for (const [path, value] of Object.entries(update.$set || {})) {
        const keys = path.split('.'), target = keys.slice(0, -1).reduce((entry, key) => entry[key] ??= {}, doc)
        target[keys.at(-1)] = structuredClone(value)
      }
      for (const [key, value] of Object.entries(update.$inc || {})) doc[key] = (doc[key] || 0) + value
      return { matchedCount: 1 }
    },
    async deleteOne(filter) { state.docs = state.docs.filter((doc) => !matches(doc, filter)) },
  }
  const publicRecords = { async findOne(filter) { return structuredClone(templates.find((doc) => matches(doc, filter)) || null) } }
  const db = { collection: (name) => name === 'public' ? publicRecords : records, client: { withSession: (callback) => callback({ async withTransaction(transaction) {
    const snapshot = structuredClone(state.docs)
    try { return await transaction() } catch (error) { state.docs = snapshot; throw error }
  } }) } }
  async function request(path, method = 'GET', body, query = {}) {
    const res = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this },
      json(value) { this.body = value; return this }, end() { return this } }
    try { await dispatch(db, path.split('/'), { method, body, query, headers: revisionHeaders(db, path, method, body) }, res, { user }) }
    catch (error) { handleApiError(error, res) }
    rememberRevision(db, path, res.body, body)
    return res
  }
  return { state, request, character: (id = first) => state.docs.find((doc) => doc._id === id).data }
}

test('tipos de dinheiro e saldos validam nome, números não negativos e vínculos de fichas', () => {
  assert.deepEqual(schemas.money.parse({ name: 'Créditos' }), { name: 'Créditos' })
  assert.equal(schemas.money.safeParse({ name: ' ' }).success, false)
  assert.equal(schemas.money.safeParse({ desc: 'Sem nome' }).success, false)
  for (const schema of [schemas.beings, schemas.agents, schemas.threats]) {
    const { class: role, ...data } = structuredClone(template)
    if (schema === schemas.agents) data.class = role
    if (schema === schemas.threats) data.vd = 80
    assert.equal(Object.hasOwn(schema.parse(data).habilities, 'money-balances'), false)
    data.habilities.money = [typeId]
    data.habilities['money-balances'] = { [typeId]: 0 }
    assert.equal(schema.parse(data).habilities['money-balances'][typeId], 0)
    for (const invalid of [-1, '10', Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
      data.habilities['money-balances'][typeId] = invalid
      assert.equal(schema.safeParse(data).success, false)
    }
    data.habilities['money-balances'][typeId] = 2.5
    assert.equal(schema.parse(data).habilities['money-balances'][typeId], 2.5)
    data.habilities.money = []
    assert.equal(schema.safeParse(data).success, false)
  }
})

test('controller cria, consulta, edita e exclui tipos de dinheiro', async () => {
  const { request } = fixture()
  assert.equal((await request('money', 'POST', { name: '' })).statusCode, 422)
  const created = await request('money', 'POST', { name: 'Ouro', desc: 'Moedas' })
  assert.equal(created.statusCode, 201)
  const path = 'money/' + created.body._id
  assert.deepEqual((await request(path)).body.data, { name: 'Ouro', desc: 'Moedas' })
  assert.equal((await request(path, 'PUT', { name: 'Prata' })).statusCode, 200)
  assert.deepEqual((await request(path)).body.data, { name: 'Prata' })
  assert.equal((await request(path, 'DELETE')).statusCode, 204)
  assert.equal((await request(path)).statusCode, 404)
})

test('quantias pertencem ao personagem, preservam dados e bloqueiam exclusão de tipos em uso', async () => {
  const { request, character } = fixture()
  const path = `money/${typeId}/balance`, before = structuredClone(character())
  const assign = (id, amount) => request(path, 'PUT', { character: id, kind: 'agents', amount })
  assert.equal((await assign(first, 10)).statusCode, 200)
  assert.equal((await assign(second, 2.5)).statusCode, 200)
  assert.equal((await assign(first, 0)).statusCode, 200)
  assert.deepEqual(character().habilities.money, [typeId])
  assert.equal(character().habilities['money-balances'][typeId], 0)
  assert.equal(character(second).habilities['money-balances'][typeId], 2.5)
  assert.deepEqual(character().caractheristics, before.caractheristics)
  assert.deepEqual(character().atributes, before.atributes)
  assert.deepEqual(character().habilities.extras, before.habilities.extras)
  assert.deepEqual((await request(`money/${typeId}`)).body.data, type.data)
  assert.equal((await request(`money/${typeId}`, 'DELETE')).statusCode, 409)
  assert.equal((await request(path, 'DELETE', { character: first, kind: 'agents' })).statusCode, 200)
  assert.deepEqual(character().habilities.money, [])
  assert.deepEqual(character().habilities['money-balances'], {})
  assert.equal((await request(`money/${typeId}`, 'DELETE')).statusCode, 409)
  assert.equal((await request(path, 'DELETE', { character: second, kind: 'agents' })).statusCode, 200)
  assert.equal((await request(`money/${typeId}`, 'DELETE')).statusCode, 204)
})

test('atribuição rejeita tipos e personagens alheios, quantias inválidas e excesso sem gravar parcialmente', async () => {
  const foreignType = { _id: '1'.repeat(24), kind: 'money', owner: other, data: { name: 'Privado' } }
  const { request, state, character } = fixture([foreignType])
  const original = structuredClone(state.docs)
  for (const [id, body, status] of [
    [typeId, { character: foreign, kind: 'agents', amount: 1 }, 404],
    [foreignType._id, { character: first, kind: 'agents', amount: 1 }, 404],
    ['2'.repeat(24), { character: first, kind: 'agents', amount: 1 }, 404],
    [typeId, { character: first, kind: 'campaigns', amount: 1 }, 422],
    [typeId, { character: first, kind: 'agents', amount: -1 }, 422],
    [typeId, { character: first, kind: 'agents', amount: '2' }, 422],
  ]) {
    assert.equal((await request(`money/${id}/balance`, 'PUT', body)).statusCode, status)
    assert.deepEqual(state.docs, original)
  }
  character().habilities.money = Array.from({ length: 500 }, (_, index) => index.toString(16).padStart(24, '0'))
  const full = structuredClone(state.docs)
  assert.equal((await request(`money/${typeId}/balance`, 'PUT', { character: first, kind: 'agents', amount: 1 })).statusCode, 422)
  assert.deepEqual(state.docs, full)
})

test('PUT da ficha salva e remove quantias em conjunto e rejeita saldos sem vínculo', async () => {
  const { request, character } = fixture()
  const data = structuredClone(character())
  data.habilities['money-balances'] = { [typeId]: 5 }
  assert.equal((await request(`agents/${first}`, 'PUT', data)).statusCode, 422)
  data.habilities.money = [typeId]
  assert.equal((await request(`agents/${first}`, 'PUT', data)).statusCode, 200)
  assert.equal(character().habilities['money-balances'][typeId], 5)
  data.habilities.money = []
  data.habilities['money-balances'] = {}
  assert.equal((await request(`agents/${first}`, 'PUT', data)).statusCode, 200)
  assert.equal((await request(`money/${typeId}`, 'DELETE')).statusCode, 204)
})

test('cria uma moeda com saldo em uma transação e reaproveita o tipo se a requisição for repetida', async () => {
  const { request, state, character } = fixture()
  const id = '3'.repeat(24), path = `money/${id}/balance`
  const data = { name: 'Prata', desc: 'Cunhada na torre' }
  const input = { character: first, kind: 'agents', amount: 2.5, creation: { source: 'new', data } }
  assert.equal((await request(path, 'PUT', { ...input, character: foreign })).statusCode, 404)
  assert.equal((await request(`money/${id}`)).statusCode, 404)
  for (let retry = 0; retry < 2; retry++) assert.equal((await request(path, 'PUT', input)).statusCode, 200)
  assert.equal(state.docs.filter((doc) => doc._id === id).length, 1)
  const saved = await request(`money/${id}`)
  assert.deepEqual(saved.body.data, data)
  assert.equal(saved.body.moneyCreatedFor, undefined)
  assert.deepEqual(character().habilities.money, [id])
  assert.equal(character().habilities['money-balances'][id], 2.5)
  assert.deepEqual(character(second).habilities.money, [])
})

test('copia moeda pública no salvamento da ficha e reverte a cópia se outro vínculo falhar', async () => {
  const templateId = '4'.repeat(24), id = '5'.repeat(24), missing = '6'.repeat(24)
  const data = { name: 'Coroa', desc: 'Moeda de circulação pública' }
  const { request, character } = fixture([], [{ _id: templateId, kind: 'money', data }])
  const edited = structuredClone(character())
  edited.habilities.money = [id, missing]
  edited.habilities['money-balances'] = { [id]: 0 }
  edited.moneyCreations = [{ id, creation: { source: 'public', templateId } }]
  assert.equal((await request(`agents/${first}`, 'PUT', edited)).statusCode, 422)
  assert.equal((await request(`money/${id}`)).statusCode, 404)
  assert.deepEqual(character().habilities.money, [])
  edited.habilities.money = [id]
  assert.equal((await request(`agents/${first}`, 'PUT', edited)).statusCode, 200)
  assert.deepEqual((await request(`money/${id}`)).body.data, data)
  assert.equal(character().habilities['money-balances'][id], 0)
  assert.equal(character().moneyCreations, undefined)
})

test('Homebrew reúne objetos, dinheiro e rituais com busca, filtros, paginação e propriedade', async () => {
  const object = { _id: '9'.repeat(24), kind: 'objects', owner: user, data: { caractheristics: { name: 'Créditos físicos' } } }
  const ritual = { _id: '8'.repeat(24), kind: 'homebrews', owner: user, inviteHash: 'oculto', data: { name: 'Ritual', category: 'ritual' } }
  const privateMoney = { _id: '7'.repeat(24), kind: 'money', owner: other, data: { name: 'Segredo' } }
  const { request } = fixture([object, ritual, privateMoney])
  const all = await request('homebrews')
  assert.equal(all.statusCode, 200)
  assert.deepEqual(all.body.map((row) => row.kind), ['money', 'objects', 'homebrews'])
  assert.equal(all.body.at(-1).inviteHash, undefined)
  assert.deepEqual((await request('homebrews', 'GET', undefined, { category: 'money' })).body.map((row) => row._id), [typeId])
  assert.deepEqual((await request('homebrews', 'GET', undefined, { category: 'object' })).body.map((row) => row._id), [object._id])
  assert.deepEqual((await request('homebrews', 'GET', undefined, { category: 'ritual' })).body.map((row) => row._id), [ritual._id])
  assert.equal((await request('homebrews', 'GET', undefined, { q: 'Créditos' })).body.length, 2)
  assert.equal((await request('homebrews', 'GET', undefined, { q: '.*' })).body.length, 0)
  assert.deepEqual((await request('homebrews', 'GET', undefined, { before: object._id })).body.map((row) => row._id), [ritual._id])
})
