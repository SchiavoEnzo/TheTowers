import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { MongoClient, ObjectId } from 'mongodb'
import { createIndexes } from '../database/indexes.js'
import { migrateCharacterRules } from '../database/character-rules.migration.js'
import { publicSeedDocuments, seedPublicTemplates } from '../database/public-templates.seed.js'
import { dispatch } from '../routes/index.js'
import { handleApiError } from '../utils/errors.js'
import { verifyAuthLimits } from './checks/auth-limits.js'
import { verifyCampaignParticipation } from './checks/campaign-participation.js'
import { verifyArchitect } from './checks/architect.js'
import { architectCollections, createArchitectIndexes } from '../architect/indexes.js'

// Explicit opt-in script. Services receive only collections with a unique test
// prefix; existing application collections are never passed to the code below.
const prefix = `drivercheck_${randomUUID().replaceAll('-', '')}_`
const allowed = new Set(['accounts', 'sessions', 'events', 'records', 'public', 'migrations', 'quotas', ...architectCollections])
let stage = 'configuração', client
const touched = new Set()
const passed = []

async function verify() {
  assert.ok(process.env.MONGODB_URI && process.env.MONGODB_DB,
    'Configure MONGODB_URI e MONGODB_DB para executar a integração.')
  client = new MongoClient(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000, maxPoolSize: 5, waitQueueTimeoutMS: 10000,
  })
  let cleanupError
  try {
    stage = 'conexão e replica set'
    await client.connect()
    const target = client.db(process.env.MONGODB_DB)
    assert.equal((await target.command({ ping: 1 })).ok, 1)
    assert.equal(target.client, client)
    const hello = await target.command({ hello: 1 })
    assert.ok(hello.setName || hello.msg === 'isdbgrid', 'As transações exigem replica set ou mongos.')
    const db = { client: target.client, collection(name) {
      assert.ok(allowed.has(name), 'Coleção fora do escopo do teste.')
      const scoped = prefix + name
      touched.add(scoped)
      return target.collection(scoped)
    } }
    passed.push('conexão, BSON/ObjectId e replica set')

    stage = 'índices e migrações'
    await createIndexes(db)
    await createArchitectIndexes(db)
    await db.collection('records').insertOne({ _id: new ObjectId().toHexString(), kind: 'agents',
      data: { caractheristics: { name: 'Teste temporário do driver' },
        atributes: { defense: 8, shield: 1, sanity: 18, dp: 1 },
        habilities: { naturals: { existance: 101 } } } })
    await migrateCharacterRules(db)
    const migrated = await db.collection('records').findOne({ kind: 'agents' })
    assert.equal(migrated.data.atributes.shield, 14)
    assert.equal(migrated.data.atributes.dp, 36)
    await migrateCharacterRules(db)
    await seedPublicTemplates(db)
    assert.equal(await db.collection('public').countDocuments(), publicSeedDocuments.length)
    await seedPublicTemplates(db)
    assert.equal(await db.collection('public').countDocuments(), publicSeedDocuments.length)
    const accountIndexes = await db.collection('accounts').listIndexes().toArray()
    assert.ok(accountIndexes.some((index) => index.key.email === 1 && index.unique))
    const sessionIndexes = await db.collection('sessions').listIndexes().toArray()
    assert.ok(sessionIndexes.some((index) => index.key.expires === 1 && index.expireAfterSeconds === 0))
    assert.ok(sessionIndexes.some((index) => index.key.user === 1 && index.key.expires === -1))
    passed.push('índices, findOneAndUpdate, pipeline de migração e bulkWrite repetível')

    let token
    const revisions = new Map()
    async function request(path, method = 'GET', body, expected = 200, authenticated = true, version) {
      const req = { method, body, query: {}, headers: authenticated && token
        ? { authorization: `Bearer ${token}` } : {} }
      const recordPath = path.endsWith('/balance') ? `${body.kind}/${body.character}` : path
      if (['PUT', 'DELETE'].includes(method)) req.headers['if-match'] = `"${version ?? revisions.get(recordPath) ?? 0}"`
      const res = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this },
        json(value) { this.body = value; return this }, end() { return this } }
      try { await dispatch(db, path.split('/'), req, res) }
      catch (error) { handleApiError(error, res) }
      assert.equal(res.statusCode, expected, `${method} ${path}: status inesperado`)
      if (res.body?._id && res.body.revision !== undefined)
        revisions.set(`${path.endsWith('/balance') ? body.kind : path.split('/')[0]}/${res.body._id}`, res.body.revision)
      return res.body
    }
    stage = 'autenticação e perfil'
    await request('agents', 'GET', undefined, 401, false)
    const credentials = { email: `${prefix}@example.invalid`, password: randomUUID() }
    await request('auth/register', 'POST', credentials, 201, false)
    const login = await request('auth/login', 'POST', credentials, 200, false)
    token = login.token
    assert.match(token, /^[a-f0-9]{64}$/)
    const profile = await request('profile')
    assert.equal(profile.email, credentials.email)
    passed.push('cadastro, senha, sessão Bearer e leitura de perfil com ObjectId')

    stage = 'limites de contas e sessões com solicitações concorrentes'
    passed.push(...await verifyAuthLimits(db, credentials, token))

    stage = 'convites, convidados e agentes de campanha'
    passed.push(...await verifyCampaignParticipation(db, credentials, token))

    stage = 'The Architect: multiplayer e persistência sem consumo de IA'
    passed.push(...await verifyArchitect(db, credentials, token))

    stage = 'CRUD e progressão de personagem'
    const data = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
    data.class = 'Personalizada — teste do driver'
    data.caractheristics.name = 'Teste temporário do driver'
    data.habilities['atained-objects'] = []
    data.habilities.money = []
    delete data.habilities['money-balances']
    data.habilities['super-ability-affinity'] = 'inteligence'
    data.habilities.extras = { dossier: { nex: 0, classPreset: null } }
    const agent = await request('agents', 'POST', data, 201)
    assert.ok(ObjectId.isValid(agent._id))
    assert.ok((await request('agents')).some(({ _id }) => _id === agent._id))
    const edited = structuredClone(agent.data)
    edited.atributes.level += 1
    edited.habilities.extras.dossier.nex = 5
    const updated = await request(`agents/${agent._id}`, 'PUT', edited)
    assert.equal(updated.data.atributes.pv, agent.data.atributes.pv + 6)
    assert.equal(updated.data.atributes.sanity, agent.data.atributes.sanity + 3)
    passed.push('criação, listagem, leitura, atualização e progressão transacional')

    stage = 'concorrência entre duas edições'
    const stale = structuredClone(updated.data), fresh = structuredClone(updated.data)
    fresh.caractheristics.history = 'Primeira edição concorrente'
    const committed = await request(`agents/${agent._id}`, 'PUT', fresh)
    await request(`agents/${agent._id}`, 'PUT', stale, 412, true, updated.revision)
    const winner = await request(`agents/${agent._id}`)
    assert.equal(winner.data.caractheristics.history, fresh.caractheristics.history)
    assert.equal(winner.revision, committed.revision)
    const raceData = structuredClone(committed.data)
    const raceResults = await Promise.all([1, 2].map(async (choice) => {
      const input = structuredClone(raceData)
      input.caractheristics.history = `Edição simultânea ${choice}`
      const res = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this },
        json(value) { this.body = value }, end() {} }
      try { await dispatch(db, ['agents', agent._id], { method: 'PUT', body: input, query: {},
        headers: { authorization: `Bearer ${token}`, 'if-match': `"${committed.revision}"` } }, res) }
      catch (error) { handleApiError(error, res) }
      return res.statusCode
    }))
    assert.deepEqual(raceResults.toSorted(), [200, 412])
    const currentAgent = await request(`agents/${agent._id}`)
    assert.equal(currentAgent.revision, committed.revision + 1)
    passed.push('versão antiga recusada e apenas uma gravação simultânea confirmada')

    stage = 'objetos, referências e rollback'
    const object = await request('objects', 'POST', {
      category: 'I', weight: 1,
      caractheristics: { name: 'Objeto temporário', desc: 'Integração do driver', age: 'Novo', formation: 'Teste' },
      atributes: { status: 'Intacto', benefits: { desc: 'Teste', status: 'Ativo' } },
    }, 201)
    const linked = structuredClone(currentAgent.data)
    linked.habilities['atained-objects'] = [object._id]
    const linkedAgent = await request(`agents/${agent._id}`, 'PUT', linked)
    await request(`objects/${object._id}`, 'DELETE', undefined, 409)
    const beforeObject = await db.collection('records').findOne({ _id: object._id })
    const moneyId = new ObjectId().toHexString()
    const invalid = structuredClone(linkedAgent.data)
    invalid.habilities.money = [moneyId, new ObjectId().toHexString()]
    invalid.habilities['money-balances'] = { [moneyId]: 1 }
    invalid.moneyCreations = [{ id: moneyId, creation: { source: 'new', data: { name: 'Moeda temporária' } } }]
    await request(`agents/${agent._id}`, 'PUT', invalid, 422)
    assert.equal(await db.collection('records').findOne({ _id: moneyId }), null)
    assert.deepEqual((await request(`agents/${agent._id}`)).data, linkedAgent.data)
    assert.equal((await db.collection('records').findOne({ _id: object._id })).refRevision, beforeObject.refRevision)
    passed.push('integridade dos vínculos e rollback de criação/atualizações após referência inválida')

    stage = 'mudanças pontuais também invalidam fichas antigas'
    const balance = await request(`money/${moneyId}/balance`, 'PUT', {
      character: agent._id, kind: 'agents', amount: 10,
      creation: { source: 'new', data: { name: 'Moeda temporária' } },
    })
    assert.equal(balance.revision, linkedAgent.revision + 1)
    await request(`agents/${agent._id}`, 'PUT', linkedAgent.data, 412, true, linkedAgent.revision)
    assert.equal((await request(`agents/${agent._id}`)).data.habilities['money-balances'][moneyId], 10)
    await request(`money/${moneyId}/balance`, 'PUT', { character: agent._id, kind: 'agents', amount: 20 }, 412, true, linkedAgent.revision)
    const withoutMoney = await request(`money/${moneyId}/balance`, 'DELETE', { character: agent._id, kind: 'agents' })
    await request(`money/${moneyId}`, 'GET')
    await request(`money/${moneyId}`, 'DELETE', undefined, 204)
    passed.push('alteração pontual de saldo preservada contra salvamento de ficha antiga')

    stage = 'cópia de modelo público e exclusões'
    const template = publicSeedDocuments.find(({ kind }) => kind === 'objects')
    const copy = await request(`public/${template._id}/copy`, 'POST', undefined, 201)
    assert.deepEqual(copy.data, template.data)
    assert.notEqual(copy._id, template._id)
    await request(`objects/${copy._id}`, 'DELETE', undefined, 204)
    const unlinked = structuredClone(withoutMoney.data)
    unlinked.habilities['atained-objects'] = []
    await request(`agents/${agent._id}`, 'PUT', unlinked)
    await request(`objects/${object._id}`, 'DELETE', undefined, 204)
    await request(`agents/${agent._id}`, 'DELETE', undefined, 204)
    await request(`agents/${agent._id}`, 'GET', undefined, 404)
    await request('auth/logout', 'POST', undefined, 204)
    await request('profile', 'GET', undefined, 401)
    assert.equal(await db.collection('sessions').countDocuments(), 0)
    passed.push('cópia pública independente, exclusões e revogação da sessão')
  } finally {
    // Drop only the exact names generated in this run, including after failures.
    if (client) {
      try {
        const target = client.db(process.env.MONGODB_DB)
        for (const name of touched) {
          assert.ok(name.startsWith(prefix) && allowed.has(name.slice(prefix.length)))
          try { await target.collection(name).drop() }
          catch (error) { if (error.code !== 26) cleanupError ??= error }
        }
        for (const name of touched) assert.equal(await target.listCollections({ name }, { nameOnly: true }).hasNext(), false)
      } finally { await client.close() }
      if (cleanupError) throw cleanupError
    }
  }
  console.log(JSON.stringify({ passed, temporaryCollectionsRemoved: touched.size }, null, 2))
}

verify().catch((error) => {
  // Driver errors can contain connection details. Keep credentials out of logs.
  console.error(`Integração MongoDB falhou em ${stage}: ${error.name}${error.code !== undefined ? ` (código ${error.code})` : ''}.`)
  if (error instanceof assert.AssertionError) console.error(error.message)
  process.exitCode = 1
})
