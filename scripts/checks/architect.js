import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { login, logout, actor } from '../../services/auth.service.js'
import { dispatch } from '../../routes/index.js'
import { handleApiError } from '../../utils/errors.js'

// Only called with the explicitly prefixed database wrapper. All generations
// are mock, even if the developer has an API key in their local environment.
export async function verifyArchitect(db, credentials, gmToken) {
  const previous = { AI_PROVIDER: process.env.AI_PROVIDER, AI_OAUTH_ENABLED: process.env.AI_OAUTH_ENABLED }
  process.env.AI_PROVIDER = 'mock'; process.env.AI_OAUTH_ENABLED = 'false'
  const tokens = [gmToken]
  async function request(raw, path, method = 'GET', body, expected = 200) {
    const res = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this }, json(value) { this.body = value }, end() {} }
    try { await dispatch(db, path.split('/'), { method, body, query: {}, headers: { authorization: `Bearer ${raw}` } }, res) }
    catch (error) { handleApiError(error, res) }
    assert.equal(res.statusCode, expected, `${method} ${path}: ${res.body?.error ?? 'resposta inesperada'}`)
    return res.body
  }
  try {
    for (let i = 0; i < 7; i++) tokens.push((await login(db, { ...credentials, email: `fixture-${i}-${credentials.email}` })).token)
    const data = JSON.parse(readFileSync(new URL('../../examples/agent.json', import.meta.url)))
    data.class = 'Personalizada'; data.habilities['atained-objects'] = []; data.habilities.money = []
    delete data.habilities['money-balances']; data.habilities.extras = { dossier: { nex: 0, classPreset: null } }
    const agents = []
    for (let i = 0; i < 8; i++) agents.push(await request(tokens[i], 'agents', 'POST', {
      ...data, caractheristics: { ...data.caractheristics, name: `Architect ${i + 1}` },
    }, 201))
    const campaign = await request(tokens[0], 'architect', 'POST', { requestId: randomUUID(), name: 'Architect temporário',
      description: 'Integração multiplayer sem consumo de IA.', agent: agents[0]._id,
      settings: { mode: 'sync', maxPlayers: 7, setting: 'Uma torre para investigação.', canon: '' } }, 201)
    const path = `architect/${campaign._id}`, base = `campaigns/${campaign._id}`
    const invite = await request(tokens[0], base + '/invites', 'POST', undefined, 201)
    for (let i = 1; i < 7; i++) await request(tokens[i], base + '/join', 'POST', { code: invite.code, agent: agents[i]._id }, 204)
    await request(tokens[7], base + '/join', 'POST', { code: invite.code, agent: agents[7]._id }, 409)
    await request(tokens[7], path, 'GET', undefined, 404)
    const initial = await request(tokens[0], path)
    const bodies = tokens.slice(0, 7).map(() => ({ requestId: randomUUID(), version: initial.version, round: 1, text: 'Investigo a passagem.', kind: 'narrative' }))
    await Promise.all(tokens.slice(0, 7).map((raw, i) => request(raw, path + '/actions', 'POST', bodies[i])))
    const after = await request(tokens[0], path)
    assert.equal(after.round.number, 2)
    assert.equal(await db.collection('architect_usage').countDocuments({ campaign: campaign._id }), 1)
    assert.equal(await db.collection('architect_actions').countDocuments({ campaign: campaign._id, round: 1 }), 7)
    assert.equal(after.world.npcs[0].name, 'Viajante')
    assert.equal(after.round.receipt, undefined)
    const cold = await promisify(execFile)(process.execPath, [new URL('./architect-restart.js', import.meta.url).pathname], {
      env: { ...process.env, ARCHITECT_TEST_RECORDS_COLLECTION: db.collection('records').collectionName,
        ARCHITECT_TEST_USER: agents[0].owner, ARCHITECT_TEST_CAMPAIGN: campaign._id }, timeout: 30000,
    })
    assert.match(cold.stdout, /cold-process campaign recovery: ok/)
    await request(tokens[0], path + '/actions', 'POST', bodies[0])
    assert.equal(await db.collection('architect_usage').countDocuments({ campaign: campaign._id }), 1)
    const recipient = agents[1].owner
    await db.collection('architect_events').insertOne({ _id: 'f'.repeat(24), campaign: campaign._id, type: 'private',
      visibility: 'private', recipients: [recipient], text: 'segredo exclusivo de teste', created: new Date() })
    assert.ok(!JSON.stringify(await request(tokens[0], path)).includes('segredo exclusivo de teste'))
    assert.ok(JSON.stringify(await request(tokens[1], path)).includes('segredo exclusivo de teste'))
    await request(tokens[1], path + '/usage', 'GET', undefined, 403)
    const usage = await request(tokens[0], path + '/usage')
    assert.equal(usage.sevenDays.calls, 1)
    assert.equal(usage.globalSpentUsd, 0)
    await request(tokens[0], path + '/commands', 'POST', { requestId: randomUUID(), version: after.version, command: 'pause' })
    const chat = { requestId: randomUUID(), text: 'O chat continua sem IA.' }
    await request(tokens[1], path + '/chat', 'POST', chat)
    await request(tokens[1], path + '/chat', 'POST', chat)
    assert.equal(await db.collection('architect_events').countDocuments({ campaign: campaign._id, type: 'chat' }), 1)
    await request(tokens[1], path + '/leave', 'POST', undefined, 204)
    await request(tokens[1], path, 'GET', undefined, 404)
    const snapshots = after.snapshots
    assert.equal(snapshots.length, 1)
    return ['The Architect: sete ações simultâneas em transações reais produzem uma geração mock e uma rodada',
      'The Architect: novo processo Node recuperou rodada, NPC e histórico somente do MongoDB',
      'The Architect: isolamento de segredos, limite de sete jogadores, idempotência, pausa, chat e saída validados sem chamadas pagas']
  } finally {
    for (const raw of tokens.slice(1)) await logout(db, await actor(db, { headers: { authorization: `Bearer ${raw}` } }))
    for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  }
}
