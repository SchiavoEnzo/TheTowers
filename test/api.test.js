import { revisionHeaders, rememberRevision } from '../test-support/revision-client.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ObjectId } from 'mongodb'
import { dispatch } from '../routes/index.js'
import { handleApiError } from '../utils/errors.js'
import { digest } from '../utils/crypto.js'
import { authDatabase } from '../test-support/auth-database.js'

const user = 'a'.repeat(24)
const other = 'b'.repeat(24)
const recordId = 'c'.repeat(24)
const agentId = 'd'.repeat(24)
const rawToken = 'e'.repeat(64)
const session = { _id: digest(rawToken), user, expires: new Date(Date.now() + 86400000) }

function database(collections) {
  return {
    collection(name) {
      assert.ok(collections[name], `Coleção inesperada: ${name}`)
      return collections[name]
    },
    client: {
      withSession: (callback) => callback({ withTransaction: (transaction) => transaction() }),
    },
  }
}

async function request(db, path, method = 'GET', body, { authenticated = true, query = {}, headers = {} } = {}) {
  const req = { method, body, query, headers: revisionHeaders(db, path, method, body, headers) }
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value },
    status(code) { this.statusCode = code; return this },
    json(value) { this.body = value; return this },
    end() { return this },
  }
  try {
    await dispatch(db, path.split('/'), req, res, authenticated ? session : undefined)
  } catch (error) {
    handleApiError(error, res)
  }
  rememberRevision(db, path, res.body, body)
  return res
}

test('cada entidade lista apenas registros acessíveis e oculta o hash de convite', async () => {
  for (const kind of ['beings', 'agents', 'threats', 'objects', 'money', 'locals', 'dates', 'campaigns', 'homebrews']) {
    let filter
    const cursor = {
      sort(value) { assert.deepEqual(value, { _id: -1 }); return this },
      limit(value) { assert.equal(value, 100); return this },
      async toArray() { return [{ _id: recordId, inviteHash: 'segredo', data: {} }] },
    }
    const db = database({ records: { find(value) { filter = value; return cursor } } })
    const res = await request(db, kind)
    assert.equal(res.statusCode, 200)
    assert.deepEqual(res.body, [{ _id: recordId, data: {}, revision: 0 }])
    assert.deepEqual(filter, kind === 'campaigns'
      ? { kind, $or: [{ owner: user }, { members: user }] }
      : kind === 'homebrews' ? { kind: { $in: ['homebrews', 'objects', 'money'] }, owner: user }
        : { kind, owner: user })
  }
})

test('busca escapa regex, filtra ameaças e mantém paginação', async () => {
  let filter
  const cursor = { sort() { return this }, limit() { return this }, async toArray() { return [] } }
  const db = database({ records: { find(value) { filter = value; return cursor } } })
  const res = await request(db, 'threats', 'GET', undefined, {
    query: { q: 'A.*[B]', element: 'medo', before: recordId },
  })
  assert.equal(res.statusCode, 200)
  assert.deepEqual(filter['data.caractheristics.name'], { $regex: 'A\\.\\*\\[B\\]', $options: 'i' })
  assert.equal(filter['data.element'], 'medo')
  assert.deepEqual(filter._id, { $lt: recordId })
})

test('rotas inválidas, métodos, IDs e autenticação recebem erros adequados', async () => {
  const db = database({})
  assert.equal((await request(db, 'desconhecido')).statusCode, 404)
  assert.equal((await request(db, `agents/${recordId}/invites`)).statusCode, 404)
  assert.equal((await request(db, 'agents/id-invalido')).statusCode, 422)
  const invalidMethod = await request(db, 'agents', 'PATCH')
  assert.equal(invalidMethod.statusCode, 405)
  assert.equal(invalidMethod.headers.Allow, 'GET, POST')
  assert.equal((await request(db, 'agents', 'GET', undefined, { authenticated: false })).statusCode, 401)
})

test('cadastro e login públicos preservam senha derivada e token armazenado como hash', async () => {
  const { db, state } = authDatabase()
  const credentials = { email: 'VIGIA@example.org', password: 'senha-de-teste-123' }
  const registered = await request(db, 'auth/register', 'POST', credentials, { authenticated: false })
  const account = state.accounts[0]
  assert.equal(registered.statusCode, 201)
  assert.equal(registered.body.email, 'vigia@example.org')
  assert.equal(registered.body.hash, undefined)
  assert.equal(account.password, undefined)
  assert.match(account.hash, /^[a-f0-9]{128}$/)
  const logged = await request(db, 'auth/login', 'POST', credentials, { authenticated: false })
  const storedSession = state.sessions[0]
  assert.equal(logged.statusCode, 200)
  assert.match(logged.body.token, /^[a-f0-9]{64}$/)
  assert.equal(storedSession._id, digest(logged.body.token))
  assert.equal(storedSession.user, account._id.toString())
  assert.ok(storedSession.expires > new Date())
  const rejected = await request(db, 'auth/login', 'POST', { ...credentials, password: 'outra-senha-123' }, { authenticated: false })
  assert.equal(rejected.statusCode, 401)
})

test('perfil vazio é rejeitado e logout revoga apenas a sessão atual', async () => {
  let removed
  const db = database({ sessions: { async deleteOne(filter) { removed = filter } } })
  const profile = await request(db, 'profile', 'PATCH', {})
  assert.equal(profile.statusCode, 422)
  const logout = await request(db, 'auth/logout', 'POST')
  assert.equal(logout.statusCode, 204)
  assert.deepEqual(removed, { _id: session._id })
})

test('rotas protegidas verificam o hash e a validade da sessão Bearer', async () => {
  let active = true
  const db = database({
    sessions: { async findOneAndUpdate(filter, pipeline, options) {
      assert.equal(filter._id, digest(rawToken))
      assert.ok(filter.expires.$gt instanceof Date)
      assert.ok(pipeline[0].$set.expires)
      assert.equal(options.returnDocument, 'after')
      return active ? session : null
    } },
    accounts: { async findOne(filter, options) {
      assert.equal(filter._id.toString(), user)
      assert.deepEqual(options.projection, { email: 1, profile: 1 })
      return { email: 'vigia@example.org', profile: { name: 'Vigia' } }
    } },
  })
  const options = { authenticated: false, headers: { authorization: `Bearer ${rawToken}` } }
  const result = await request(db, 'profile', 'GET', undefined, options)
  assert.equal(result.statusCode, 200)
  assert.equal(result.body.profile.name, 'Vigia')
  active = false
  assert.equal((await request(db, 'profile', 'GET', undefined, options)).statusCode, 401)
})

test('fichas compartilhadas só podem ser consultadas por participantes da campanha', async () => {
  let participates = true
  const db = database({ records: { async findOne(filter) {
    if (filter.kind === 'campaigns') {
      assert.equal(filter['data.users'], agentId)
      assert.deepEqual(filter.$or, [{ owner: user }, { members: user }])
      return participates ? { _id: recordId } : null
    }
    return filter.owner ? null : { _id: agentId, owner: other, data: {} }
  } } })
  assert.equal((await request(db, `agents/${agentId}`)).statusCode, 200)
  participates = false
  assert.equal((await request(db, `agents/${agentId}`)).statusCode, 404)
})

test('criação valida o modelo e registra a entidade com seu proprietário', async () => {
  let inserted
  const db = database({ records: { async insertOne(document) { inserted = document } } })
  assert.equal((await request(db, 'locals', 'POST', { name: 'Torre' })).statusCode, 422)
  const result = await request(db, 'locals', 'POST', { name: 'Torre', desc: 'Local da missão' })
  assert.equal(result.statusCode, 201)
  assert.equal(inserted.kind, 'locals')
  assert.equal(inserted.owner, user)
  assert.match(inserted._id, /^[a-f0-9]{24}$/)
  assert.deepEqual(result.body, inserted)
})

test('criação de agentes aplica as três classes base e preserva o fluxo de classes personalizadas', async () => {
  const example = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
  const records = new Map()
  const db = database({ records: {
    async insertOne(document) { records.set(document._id, structuredClone(document)) },
    async findOne({ _id }) { return records.get(_id) },
    async updateOne({ _id }, { $set }) { Object.assign(records.get(_id), structuredClone($set)) },
  } })
  const catalog = await request(db, 'agent-classes')
  assert.equal(catalog.statusCode, 200)
  assert.deepEqual(catalog.body.classes.map(({ name }) => name), ['Combatente', 'Especialista', 'Ocultista'])

  const choices = ['investigation', 'medicine', 'science', 'art', 'crime', 'intuition', 'technology', 'fight', 'perception']
  const presets = [
    { id: 'combatente', groupSkills: ['fight', 'reflex'], additionalSkills: choices.slice(0, 3) },
    { id: 'especialista', groupSkills: [], additionalSkills: choices, specialties: ['investigation', 'medicine'] },
    { id: 'ocultista', groupSkills: ['ocultism', 'force'], additionalSkills: choices.slice(0, 5) },
  ]
  for (const [index, selection] of presets.entries()) {
    const created = await request(db, 'agents', 'POST', { ...example, classSelection: selection })
    assert.equal(created.statusCode, 201)
    const { _id, data } = created.body
    const preset = catalog.body.classes[index]
    const dossier = data.habilities.extras.dossier
    assert.equal(data.class, preset.name)
    assert.equal(data.classSelection, undefined)
    assert.equal(dossier.nex, 5)
    assert.deepEqual(dossier.abilities.map(({ name }) => name), preset.abilities.map(({ name }) => name))
    const trained = [...selection.groupSkills, ...selection.additionalSkills]
    assert.deepEqual(Object.keys(dossier.skills).sort(), trained.toSorted())
    for (const key of trained) assert.equal(data.habilities.lasts[key], 5)
    if (selection.specialties) assert.deepEqual(dossier.abilities[1].specialties, selection.specialties)

    dossier.customNote = 'Preparar relato para a próxima sessão.'
    assert.equal((await request(db, `agents/${_id}`, 'PUT', data)).statusCode, 200)
    assert.deepEqual((await request(db, `agents/${_id}`)).body.data, data)
  }

  const custom = await request(db, 'agents', 'POST', example)
  assert.equal(custom.statusCode, 201)
  assert.equal(custom.body.data.class, example.class)
  assert.deepEqual(custom.body.data.habilities.extras, { dossier: { superProgression: { baselineNex: 0, rolls: [] } } })
})

test('API rejeita perícias repetidas e especialidades de Perito inválidas sem criar ficha', async () => {
  const example = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
  const db = database({})
  const invalidSelections = [
    { id: 'combatente', groupSkills: ['fight', 'reflex'], additionalSkills: ['fight', 'science', 'art'] },
    { id: 'ocultista', groupSkills: ['ocultism', 'fight'], additionalSkills: ['reflex', 'science', 'art', 'crime', 'medicine'] },
    { id: 'especialista', groupSkills: [], additionalSkills: ['fight', 'science', 'art', 'crime', 'medicine', 'intuition', 'technology', 'initiative', 'perception'], specialties: ['fight', 'art'] },
  ]
  for (const classSelection of invalidSelections)
    assert.equal((await request(db, 'agents', 'POST', { ...example, classSelection })).statusCode, 422)
})

test('catálogo de origens autenticado e cadastro persistem os benefícios sem reaplicá-los na edição', async () => {
  let stored
  const db = database({ records: {
    async insertOne(document) { stored = structuredClone(document) },
    async findOne() { return stored },
    async updateOne(filter, { $set }) { stored.data = structuredClone($set.data) },
  } })
  const catalog = await request(db, 'agent-origins')
  assert.equal(catalog.statusCode, 200)
  assert.equal(catalog.body.origins.length, 26)
  assert.equal((await request(database({}), 'agent-origins', 'GET', undefined, { authenticated: false })).statusCode, 401)
  const input = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
  input.originSelection = { id: 'investigador' }
  const created = await request(db, 'agents', 'POST', input)
  assert.equal(created.statusCode, 201)
  const { data, _id } = created.body
  assert.equal(data.caractheristics.origin, 'Investigador')
  assert.equal(data.habilities.lasts.investigation, 5)
  assert.equal(data.habilities.lasts.perception, 5)
  assert.equal(data.habilities.extras.dossier.abilities[0].name, 'Faro para Pistas')
  assert.equal(data.originSelection, undefined)
  assert.equal((await request(db, `agents/${_id}`, 'PUT', data)).statusCode, 200)
  assert.deepEqual((await request(db, `agents/${_id}`)).body.data, data)
  assert.equal(stored.data.habilities.extras.dossier.abilities.length, 1)
})

test('criação e edição calculam os máximos e limitam Existência mesmo com valores manuais no pedido', async () => {
  const data = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
  let stored
  const db = database({ records: {
    async insertOne(document) { stored = structuredClone(document) },
    async findOne() { return stored },
    async updateOne(_, { $set }) { Object.assign(stored, structuredClone($set)) },
  } })
  Object.assign(data.atributes, { defense: 7, sanity: 9, shield: 200, dp: 300, 'current-dp': 0 })
  delete data.atributes['current-shield']
  data.habilities.naturals.existance = 14
  const created = await request(db, 'agents', 'POST', data)
  assert.equal(created.statusCode, 201)
  assert.equal(stored.data.atributes.shield, 12.25)
  assert.equal(stored.data.atributes['current-shield'], 12.25)
  assert.equal(stored.data.atributes.dp, 18)
  assert.equal(stored.data.atributes['current-dp'], 0)
  assert.equal(stored.data.habilities.naturals.existance, 10)

  Object.assign(data.atributes, { defense: 3, 'current-shield': 12.25, sanity: 2, 'current-dp': 10 })
  data.habilities.naturals.existance = 4
  const edited = await request(db, `agents/${stored._id}`, 'PUT', data)
  assert.equal(edited.statusCode, 200)
  assert.equal(stored.data.atributes.shield, 5.25)
  assert.equal(stored.data.atributes['current-shield'], 5.25)
  assert.equal(stored.data.atributes.dp, 4)
  assert.equal(stored.data.atributes['current-dp'], 4)
  assert.equal(stored.data.habilities.naturals.existance, 4)
})

test('controller de homebrew cria, consulta, edita e exclui rituais com todos os campos', async () => {
  let stored
  const own = (filter) => stored && (!filter._id || filter._id === stored._id)
    && (!filter.kind || filter.kind === stored.kind) && (!filter.owner || filter.owner === stored.owner)
  const db = database({ records: {
    async insertOne(document) { stored = structuredClone(document) },
    async findOne(filter) { return filter.$or ? null : own(filter) ? structuredClone(stored) : null },
    async updateOne(filter, update) { assert.ok(own(filter)); stored.data = structuredClone(update.$set.data) },
    async deleteOne(filter) { assert.ok(own(filter)); stored = null },
  } })
  const input = { name: 'Chama', desc: 'Chama ritualística', category: 'ritual',
    elements: ['Fogo', 'Medo'], area: '3 m', circle: 2, execution: 'Uma ação', range: '9 m',
    effect: 'Causa dano', resistances: 'Reflexos', baseDice: 2, maxFinalDice: 6, extras: { custom: true } }
  assert.equal((await request(db, 'homebrews', 'POST', { ...input, maxFinalDice: 1 })).statusCode, 422)
  assert.equal(stored, undefined)
  const created = await request(db, 'homebrews', 'POST', input)
  assert.equal(created.statusCode, 201)
  assert.deepEqual(created.body.data, input)
  assert.equal(created.body.owner, user)
  const path = 'homebrews/' + stored._id
  assert.deepEqual((await request(db, path)).body.data, input)
  const edited = { ...input, elements: ['Sangue'], area: '6 m', circle: 3,
    execution: 'Duas ações', range: '18 m', effect: 'Novo efeito', resistances: 'Fortitude', baseDice: 3, maxFinalDice: 9 }
  const updated = await request(db, path, 'PUT', edited)
  assert.equal(updated.statusCode, 200)
  assert.deepEqual(updated.body.data, edited)
  assert.deepEqual((await request(db, path)).body.data, edited)
  assert.equal((await request(db, path, 'PUT', { ...edited, baseDice: 1.5 })).statusCode, 422)
  assert.deepEqual(stored.data, edited)
  stored.owner = other
  assert.equal((await request(db, path)).statusCode, 404)
  assert.equal((await request(db, path, 'PUT', edited)).statusCode, 404)
  assert.equal((await request(db, path, 'DELETE')).statusCode, 404)
  stored.owner = user
  assert.equal((await request(db, path, 'DELETE')).statusCode, 204)
  assert.equal((await request(db, path)).statusCode, 404)
})

test('edição de campanha mantém agentes de jogadores já vinculados e valida novos vínculos', async () => {
  const previous = { data: { users: [agentId] } }
  const references = []
  const db = database({ records: {
    async findOne() { return previous },
    async updateOne(filter, update) {
      if (update.$inc) references.push(filter)
      return { matchedCount: 1 }
    },
  } })
  const input = {
    name: 'Torre', desc: 'Missão', start: '2026-01-01T00:00:00Z', end: '2026-01-02T00:00:00Z',
    users: [agentId, other], enemies: [], locals: [],
    dificulty: { level: 1, 'rolling-minimum-level': 5 },
  }
  const result = await request(db, `campaigns/${recordId}`, 'PUT', input)
  assert.equal(result.statusCode, 200)
  assert.deepEqual(references, [
    { _id: agentId, kind: 'agents' },
    { _id: other, kind: 'agents', owner: user },
  ])
})

test('agente salva espaço e objetos completos preservando itens antigos do inventário', async () => {
  const data = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
  const legacy = { name: 'Anotação antiga' }
  data.habilities.extras.dossier = { inventory: [legacy] }
  let stored = { _id: agentId, kind: 'agents', owner: user, data }
  const db = database({ records: {
    async findOne() { return structuredClone(stored) },
    async updateOne(filter, { $set }) { stored = { ...stored, ...structuredClone($set) } },
  } })
  const path = `agents/${agentId}`
  const next = structuredClone(data)
  const inventory = next.habilities.extras.dossier.inventory
  inventory[0].description = ''
  const object = {
    name: 'Lanterna', category: 'II',
    caractheristics: { name: 'Lanterna', desc: 'Ilumina', age: 'Nova', formation: 'Metal' },
    atributes: { status: 'Intacta', benefits: { desc: 'Luz', status: 'Ativo' } },
  }
  inventory.push(object)
  next.space = 2
  assert.equal((await request(db, path, 'PUT', next)).statusCode, 422)
  object.weight = 3
  assert.equal((await request(db, path, 'PUT', next)).statusCode, 200)
  assert.equal(stored.data.space, 2)
  assert.deepEqual(stored.data.habilities.extras.dossier.inventory, inventory)
})

test('exclusão de agente ou ameaça exige propriedade e ausência de vínculos', async () => {
  for (const kind of ['agents', 'threats']) {
    let record = { _id: recordId, owner: user, kind }
    let linked = true
    const db = database({ records: {
      async findOne(filter) {
        if (filter.$or) return linked ? { _id: other } : null
        return record && filter._id === record._id && filter.owner === record.owner && filter.kind === record.kind ? record : null
      },
      async deleteOne(filter) {
        assert.deepEqual(filter, { _id: recordId, owner: user, kind,
          $or: [{ revision: 0 }, { revision: { $exists: false } }] })
        record = null
      },
    } })
    const path = `${kind}/${recordId}`
    assert.equal((await request(db, path, 'DELETE')).statusCode, 409)
    linked = false
    record.owner = other
    assert.equal((await request(db, path, 'DELETE')).statusCode, 404)
    record.owner = user
    assert.equal((await request(db, path, 'DELETE')).statusCode, 204)
    assert.equal((await request(db, path, 'GET')).statusCode, 404)
  }
})

test('exclusão impede registros vinculados e remove eventos ao excluir campanha', async () => {
  let linked = true, eventsRemoved = false, removed = false
  const db = database({
    records: {
      async findOne(filter) { return filter._id ? { _id: recordId } : linked ? { _id: other } : null },
      async deleteOne() { removed = true },
    },
    events: { async deleteMany(filter) { assert.deepEqual(filter, { campaign: recordId }); eventsRemoved = true } },
  })
  assert.equal((await request(db, `campaigns/${recordId}`, 'DELETE')).statusCode, 409)
  assert.equal(removed, false)
  assert.equal(eventsRemoved, false)
  linked = false
  assert.equal((await request(db, `campaigns/${recordId}`, 'DELETE')).statusCode, 204)
  assert.equal(removed, true)
  assert.equal(eventsRemoved, true)
})

test('rolagens respeitam a propriedade do agente e registram dado e bônus', async () => {
  let owner = other, saved
  const db = database({
    records: { async findOne(filter) {
      return filter.kind === 'campaigns'
        ? { owner: other, data: { users: [agentId] } }
        : { owner, data: { habilities: { lasts: { fight: 3, perception: 2 } } } }
    } },
    events: { async insertOne(event) { saved = event } },
  })
  const input = { agent: agentId, group: 'attack', key: 'fight' }
  assert.equal((await request(db, `campaigns/${recordId}/rolls`, 'POST', input)).statusCode, 403)
  owner = user
  assert.equal((await request(db, `campaigns/${recordId}/rolls`, 'POST', { ...input, key: 'perception' })).statusCode, 422)
  const result = await request(db, `campaigns/${recordId}/rolls`, 'POST', input)
  assert.equal(result.statusCode, 201)
  assert.ok(saved.die >= 1 && saved.die <= 20)
  assert.equal(saved.bonus, 3)
  assert.equal(saved.total, saved.die + 3)
  assert.equal(saved.by, user)
})

test('apenas o mestre gera convites e os códigos são gravados como hash', async () => {
  let owner = other, updated
  const db = database({ records: {
    async findOne() { return { owner } },
    async updateOne(filter, update) { updated = { filter, update }; return { matchedCount: 1 } },
  } })
  assert.equal((await request(db, `campaigns/${recordId}/invites`, 'POST')).statusCode, 403)
  owner = user
  const invited = await request(db, `campaigns/${recordId}/invites`, 'POST')
  assert.equal(invited.statusCode, 201)
  assert.equal(updated.update.$set.inviteHash, digest(invited.body.code))
  const joined = await request(db, `campaigns/${recordId}/join`, 'POST', { code: invited.body.code })
  assert.equal(joined.statusCode, 422)
})

test('apenas o mestre lista e remove participantes e pode desvincular um agente', async () => {
  const remaining = 'f'.repeat(24), otherAgent = '1'.repeat(24)
  const campaign = { owner: other, members: [user, remaining], data: { users: [agentId, otherAgent] } }
  const accounts = { find(filter, options) {
    assert.deepEqual(filter._id.$in.map((id) => id.toString()), [other, remaining])
    assert.deepEqual(options.projection, { 'profile.name': 1 })
    return { async toArray() { return [{ _id: new ObjectId(other), profile: { name: 'Jogadora' } }] } }
  } }
  const writes = []
  const records = {
    async findOne() { return campaign },
    find(filter) {
      assert.deepEqual(filter, { kind: 'agents', owner: other, _id: { $in: [agentId, otherAgent] } })
      return { async toArray() { return [{ _id: agentId }] } }
    },
    async updateOne(filter, update) { writes.push({ filter, update }) },
  }
  const db = database({ records, accounts })
  const path = `campaigns/${recordId}`
  assert.equal((await request(db, `${path}/members`)).statusCode, 403)
  assert.equal((await request(db, `${path}/members`, 'DELETE', { member: remaining })).statusCode, 403)
  assert.equal((await request(db, `${path}/agents`, 'DELETE', { agent: agentId })).statusCode, 403)
  campaign.owner = user
  campaign.members = [user, other, remaining]
  assert.deepEqual((await request(db, `${path}/members`)).body, [{ id: other, name: 'Jogadora' }, { id: remaining, name: null }])
  assert.equal((await request(db, `${path}/members`, 'DELETE', { member: user })).statusCode, 422)
  assert.equal((await request(db, `${path}/members`, 'DELETE', { member: other })).statusCode, 204)
  assert.equal((await request(db, `${path}/agents`, 'DELETE', { agent: otherAgent })).statusCode, 204)
  assert.deepEqual(writes, [
    { filter: { _id: recordId, kind: 'campaigns', owner: user }, update: { $pull: { members: other, 'data.users': { $in: [agentId] } }, $inc: { revision: 1 } } },
    { filter: { _id: recordId, kind: 'campaigns', owner: user }, update: { $pull: { 'data.users': otherAgent }, $inc: { revision: 1 } } },
  ])
})

test('combates exigem o mestre e preservam uma cópia das ameaças da campanha', async () => {
  let owner = other, saved
  const sheet = { caractheristics: { name: 'Ameaça' } }
  const db = database({
    records: {
      async findOne() { return { owner, data: { enemies: [agentId] } } },
      find(filter) {
        assert.deepEqual(filter, { kind: 'threats', _id: { $in: [agentId] } })
        return { async toArray() { return [{ _id: agentId, data: sheet }] } }
      },
    },
    events: { async insertOne(event) { saved = event } },
  })
  const input = { name: 'Encontro', threats: [agentId] }
  assert.equal((await request(db, `campaigns/${recordId}/combats`, 'POST', input)).statusCode, 403)
  owner = user
  assert.equal((await request(db, `campaigns/${recordId}/combats`, 'POST', { ...input, threats: [other] })).statusCode, 422)
  const result = await request(db, `campaigns/${recordId}/combats`, 'POST', input)
  assert.equal(result.statusCode, 201)
  assert.equal(saved.type, 'combats')
  assert.deepEqual(saved.threats, [{ id: agentId, sheet }])
})
