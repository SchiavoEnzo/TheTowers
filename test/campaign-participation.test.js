import test from 'node:test'
import assert from 'node:assert/strict'
import { dispatch } from '../routes/index.js'
import { handleApiError } from '../utils/errors.js'
import { digest } from '../utils/crypto.js'

const gm = 'a'.repeat(24), guest = 'b'.repeat(24), stranger = 'c'.repeat(24)
const campaignId = 'd'.repeat(24), gmAgent = 'e'.repeat(24), guestAgent = 'f'.repeat(24), code = '2'.repeat(64)
function fixture() {
  const campaign = { _id: campaignId, kind: 'campaigns', owner: gm, members: [], revision: 0,
    inviteHash: digest(code), inviteExpires: new Date(Date.now() + 60000),
    data: { name: 'Missão de teste', desc: 'Explorar as torres', users: [], enemies: [], allies: [], locals: [], dates: [] } }
  let rows = [campaign, ...[[gmAgent, gm, 'Agente do mestre'], [guestAgent, guest, 'Agente convidado']].map(([_id, owner, name]) =>
    ({ _id, kind: 'agents', owner, data: { caractheristics: { name, 'player-name': 'Jogador', history: 'Dado privado fora do resumo' },
      class: 'Combatente', rank: 'Recruta', habilities: { main: { intellect: 99 } } } }))]
  const get = (row, path) => path.split('.').reduce((value, key) => value?.[key], row)
  function matches(row, filter) {
    return Object.entries(filter).every(([key, value]) => {
      if (key === '$or') return value.some((part) => matches(row, part))
      const actual = get(row, key)
      if (value && typeof value === 'object' && '$in' in value) return value.$in.includes(actual)
      if (value && typeof value === 'object' && '$gt' in value) return actual > value.$gt
      return Array.isArray(actual) ? actual.includes(value) : actual === value
    })
  }
  const records = {
    async findOne(filter) { return structuredClone(rows.find((row) => matches(row, filter)) ?? null) },
    find(filter) { return { async toArray() { return structuredClone(rows.filter((row) => matches(row, filter))) } } },
    async updateOne(filter, update) {
      const row = rows.find((row) => matches(row, filter))
      if (!row) return { matchedCount: 0 }
      for (const [path, value] of Object.entries(update.$set ?? {})) {
        const parts = path.split('.'), target = parts.slice(0, -1).reduce((item, key) => item[key], row)
        target[parts.at(-1)] = structuredClone(value)
      }
      for (const [key, value] of Object.entries(update.$inc ?? {})) row[key] = (row[key] ?? 0) + value
      for (const [path, value] of Object.entries(update.$pull ?? {})) {
        const parts = path.split('.'), target = parts.slice(0, -1).reduce((item, key) => item[key], row)
        target[parts.at(-1)] = target[parts.at(-1)].filter((item) => value?.$in ? !value.$in.includes(item) : item !== value)
      }
      return { matchedCount: 1 }
    },
  }
  const db = { collection(name) { assert.equal(name, 'records'); return records },
    client: { withSession: (callback) => callback({ async withTransaction(callback) {
      const snapshot = structuredClone(rows)
      try { return await callback() } catch (error) { rows = snapshot; throw error }
    } }) } }
  async function request(user, endpoint, method = 'GET', body) {
    const res = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this },
      json(body) { this.body = body }, end() {} }
    try { await dispatch(db, ['campaigns', campaignId, ...endpoint.split('/')], { method, body, headers: {}, query: {} }, res, { user }) }
    catch (error) { handleApiError(error, res) }
    return res
  }
  return { request, campaign: () => rows[0] }
}

test('convidado só entra com agente próprio e vínculo/participação são gravados juntos', async () => {
  const f = fixture()
  assert.equal((await f.request(guest, 'agents')).statusCode, 404)
  assert.equal((await f.request(guest, 'join', 'POST', { code })).statusCode, 422)
  assert.equal((await f.request(guest, 'join', 'POST', { code, agent: gmAgent })).statusCode, 422)
  assert.deepEqual(f.campaign().members, [])
  assert.deepEqual(f.campaign().data.users, [])
  assert.equal((await f.request(guest, 'join', 'POST', { code, agent: guestAgent })).statusCode, 204)
  assert.deepEqual(f.campaign().members, [guest])
  assert.deepEqual(f.campaign().data.users, [guestAgent])
  const revision = f.campaign().revision
  assert.equal((await f.request(guest, 'join', 'POST', { code, agent: guestAgent })).statusCode, 204)
  assert.equal(f.campaign().revision, revision)
})

test('convite inválido/expirado não concede acesso e prévia válida expõe só informações do convite', async () => {
  const f = fixture()
  assert.equal((await f.request(guest, 'invites/preview', 'POST', { code: '3'.repeat(64) })).statusCode, 404)
  const preview = await f.request(guest, 'invites/preview', 'POST', { code })
  assert.equal(preview.statusCode, 200)
  assert.deepEqual(Object.keys(preview.body).sort(), ['campaign', 'description', 'expires', 'name'])
  f.campaign().inviteExpires = new Date(Date.now() - 1000)
  assert.equal((await f.request(guest, 'join', 'POST', { code, agent: guestAgent })).statusCode, 404)
  assert.equal((await f.request(guest, 'invites/preview', 'POST', { code })).statusCode, 404)
  assert.deepEqual(f.campaign().members, [])
})

test('mestre adiciona agentes próprios; participantes veem resumos e não podem vincular agentes alheios', async () => {
  const f = fixture()
  assert.equal((await f.request(gm, 'agents', 'POST', { agent: gmAgent })).statusCode, 204)
  assert.equal((await f.request(gm, 'agents', 'POST', { agent: guestAgent })).statusCode, 422)
  await f.request(guest, 'join', 'POST', { code, agent: guestAgent })
  const roster = await f.request(guest, 'agents')
  assert.deepEqual(roster.body.map(({ data }) => data.caractheristics.name), ['Agente do mestre', 'Agente convidado'])
  assert.equal(roster.body[0].data.caractheristics.history, undefined)
  assert.equal(roster.body[0].data.habilities, undefined)
  assert.equal((await f.request(stranger, 'agents')).statusCode, 404)
  assert.equal((await f.request(guest, 'invites', 'POST')).statusCode, 403)
  assert.equal((await f.request(guest, 'agents', 'DELETE', { agent: gmAgent })).statusCode, 403)
  await f.request(gm, 'members', 'DELETE', { member: guest })
  assert.deepEqual(f.campaign().data.users, [gmAgent])
  assert.equal((await f.request(guest, 'agents')).statusCode, 404)
})

test('entrada por convite respeita o limite de agentes sem adicionar um convidado parcialmente', async () => {
  const f = fixture()
  f.campaign().data.users = Array.from({ length: 500 }, (_, n) => n.toString(16).padStart(24, '0'))
  assert.equal((await f.request(guest, 'join', 'POST', { code, agent: guestAgent })).statusCode, 422)
  assert.deepEqual(f.campaign().members, [])
  assert.equal(f.campaign().data.users.length, 500)
})
