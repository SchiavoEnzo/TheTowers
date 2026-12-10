import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { login, logout, actor } from '../../services/auth.service.js'
import { dispatch } from '../../routes/index.js'
import { handleApiError } from '../../utils/errors.js'
import { digest } from '../../utils/crypto.js'

export async function verifyCampaignParticipation(db, credentials, gmToken) {
  const guestLogin = await login(db, { ...credentials, email: `fixture-0-${credentials.email}` })
  const guestToken = guestLogin.token
  async function request(raw, path, method = 'GET', body, expected = 200) {
    const res = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this },
      json(body) { this.body = body }, end() {} }
    try { await dispatch(db, path.split('/'), { method, body, query: {},
      headers: { authorization: `Bearer ${raw}`, 'if-match': '"0"' } }, res) }
    catch (error) { handleApiError(error, res) }
    assert.equal(res.statusCode, expected, `${method} ${path}: resposta inesperada`)
    return res.body
  }
  try {
    const data = JSON.parse(readFileSync(new URL('../../examples/agent.json', import.meta.url)))
    data.class = 'Personalizada'; data.habilities['atained-objects'] = []; data.habilities.money = []
    delete data.habilities['money-balances']
    data.habilities.extras = { dossier: { nex: 0, classPreset: null } }
    const gmAgent = await request(gmToken, 'agents', 'POST', data, 201)
    const guestAgent = await request(guestToken, 'agents', 'POST', { ...data,
      caractheristics: { ...data.caractheristics, name: 'Agente convidado temporário' } }, 201)
    const campaign = await request(gmToken, 'campaigns', 'POST', {
      name: 'Campanha temporária', desc: 'Teste de convites e agentes',
      start: '2026-12-01T12:00:00Z', end: '2026-12-30T12:00:00Z',
      dificulty: { level: 1, 'rolling-minimum-level': 5 }, users: [], enemies: [], locals: [],
    }, 201)
    const path = `campaigns/${campaign._id}`
    await request(gmToken, path + '/agents', 'POST', { agent: gmAgent._id }, 204)
    await request(gmToken, path + '/agents', 'POST', { agent: guestAgent._id }, 422)
    const firstInvite = await request(gmToken, path + '/invites', 'POST', undefined, 201)
    const invite = await request(gmToken, path + '/invites', 'POST', undefined, 201)
    await request(guestToken, path + '/invites/preview', 'POST', { code: firstInvite.code }, 404)
    const stored = await db.collection('records').findOne({ _id: campaign._id })
    assert.equal(stored.inviteHash, digest(invite.code))
    assert.equal(stored.code, undefined)
    const preview = await request(guestToken, path + '/invites/preview', 'POST', { code: invite.code })
    assert.equal(preview.name, campaign.data.name)
    assert.equal(preview.members, undefined)
    await request(guestToken, path, 'GET', undefined, 404)
    await request(guestToken, path + '/join', 'POST', { code: invite.code }, 422)
    await request(guestToken, path + '/join', 'POST', { code: invite.code, agent: gmAgent._id }, 422)
    assert.deepEqual((await request(gmToken, path)).members, [])
    await request(guestToken, path + '/join', 'POST', { code: invite.code, agent: guestAgent._id }, 204)
    const joined = await request(guestToken, path)
    assert.deepEqual(joined.data.users, [gmAgent._id, guestAgent._id])
    const afterJoin = joined.revision
    await request(guestToken, path + '/join', 'POST', { code: invite.code, agent: guestAgent._id }, 204)
    assert.equal((await request(guestToken, path)).revision, afterJoin)
    const roster = await request(guestToken, path + '/agents')
    assert.equal(roster.length, 2)
    assert.equal(roster[1].data.caractheristics.name, guestAgent.data.caractheristics.name)
    assert.equal(roster[0].data.habilities, undefined)
    await request(guestToken, `agents/${gmAgent._id}`)
    await request(guestToken, `agents/${gmAgent._id}`, 'PUT', gmAgent.data, 404)
    await request(guestToken, path + '/invites', 'POST', undefined, 403)
    await request(guestToken, path + '/agents', 'DELETE', { agent: gmAgent._id }, 403)
    await request(gmToken, path + '/members', 'DELETE', { member: guestAgent.owner }, 204)
    await request(guestToken, path, 'GET', undefined, 404)
    await request(guestToken, `agents/${gmAgent._id}`, 'GET', undefined, 404)
    assert.deepEqual((await request(gmToken, path)).data.users, [gmAgent._id])
    return [
      'convite obrigatório com agente próprio e entrada/vínculo na mesma transação',
      'nomes dos agentes compartilhados, ficha alheia somente leitura e remoção revoga acesso',
      'convite substituído recusado e aceite repetido não duplica participação',
    ]
  } finally {
    await logout(db, await actor(db, { headers: { authorization: `Bearer ${guestToken}` } }))
  }
}
