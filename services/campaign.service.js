import { randomInt } from 'node:crypto'
import { ObjectId } from 'mongodb'
import { campaignJoin, campaignMember, combat, inviteCode, joinedAgent, roll } from '../models/event.model.js'
import { ids } from '../models/shared.js'
import { fail } from '../utils/errors.js'
import { digest, token } from '../utils/crypto.js'
import { member, newId, visible } from '../utils/records.js'
import { validateRefs } from '../utils/references.js'
import { enrollArchitectPlayer, detachArchitectPlayer } from '../architect/service.js'

async function getCampaign(db, user, campaignId, session) {
  const campaign = await db.collection('records').findOne({
    _id: campaignId, kind: 'campaigns', ...member(user),
  }, { session })
  if (!campaign) fail(404, 'Campanha indisponível')
  return campaign
}

async function managedCampaign(db, user, campaignId, session) {
  const campaign = await getCampaign(db, user, campaignId, session)
  if (campaign.owner !== user) fail(403, 'Apenas o mestre pode gerenciar os participantes')
  return campaign
}

export async function listCampaignMembers(db, user, campaignId) {
  const campaign = await managedCampaign(db, user, campaignId)
  const members = (campaign.members ?? []).filter((id) => id !== campaign.owner)
  if (!members.length) return []
  const accounts = await db.collection('accounts').find({ _id: { $in: members.map((id) => new ObjectId(id)) } },
    { projection: { 'profile.name': 1 } }).toArray()
  const names = new Map(accounts.map(({ _id, profile }) => [_id.toString(), profile?.name]))
  return members.map((id) => ({ id, name: names.get(id) || null }))
}

export async function removeCampaignMember(db, user, campaignId, input) {
  const { member: memberId } = campaignMember.parse(input)
  const records = db.collection('records')
  await db.client.withSession((session) => session.withTransaction(async () => {
    const campaign = await managedCampaign(db, user, campaignId, session)
    if (memberId === campaign.owner) fail(422, 'O mestre é o proprietário da campanha')
    if (!campaign.members?.includes(memberId)) return
    if (campaign.architect) await detachArchitectPlayer(db, campaign, memberId, session)
    const agents = await records.find({ kind: 'agents', owner: memberId, _id: { $in: campaign.data.users } },
      { projection: { _id: 1 }, session }).toArray()
    await records.updateOne({ _id: campaignId, kind: 'campaigns', owner: user }, {
      $pull: { members: memberId, 'data.users': { $in: agents.map(({ _id }) => _id) } }, $inc: { revision: 1 },
    }, { session })
  }))
}

export async function removeCampaignAgent(db, user, campaignId, input) {
  const { agent } = joinedAgent.parse(input)
  const campaign = await managedCampaign(db, user, campaignId)
  if (campaign.architect) fail(422, 'Em The Architect, remova o convidado para desvincular seu agente. O administrador mantém seu próprio agente.')
  await db.collection('records').updateOne({ _id: campaignId, kind: 'campaigns', owner: user },
    { $pull: { 'data.users': agent }, $inc: { revision: 1 } })
}

export async function joinCampaign(db, user, campaignId, input) {
  const { code, agent } = campaignJoin.parse(input)
  const records = db.collection('records')
  await db.client.withSession((session) => session.withTransaction(async () => {
    const filter = invitationFilter(campaignId, code)
    const campaign = await records.findOne(filter, { session })
    if (!campaign) fail(404, 'Convite inválido ou expirado')
    if (campaign.architect) await enrollArchitectPlayer(db, campaign, user, agent, session)
    const users = ids.parse([...new Set([...campaign.data.users, agent])])
    const members = ids.parse([...new Set([...(campaign.members ?? []), ...(campaign.owner === user ? [] : [user])])])
    await validateRefs(records, 'campaigns',
      { users: [agent], enemies: [], allies: [], locals: [], dates: [] }, user, null, session)
    if (campaign.data.users.includes(agent) && (campaign.owner === user || campaign.members?.includes(user))) return
    const result = await records.updateOne(filter,
      { $set: { members, 'data.users': users }, $inc: { revision: 1 } }, { session })
    if (!result.matchedCount) fail(404, 'Convite inválido ou expirado')
  }))
}

function invitationFilter(campaignId, code) {
  return { _id: campaignId, kind: 'campaigns', inviteHash: digest(code), inviteExpires: { $gt: new Date() } }
}

export async function previewCampaignInvite(db, campaignId, input) {
  const { code } = inviteCode.parse(input)
  const campaign = await db.collection('records').findOne(invitationFilter(campaignId, code))
  if (!campaign) fail(404, 'Convite inválido ou expirado')
  return { campaign: campaignId, name: campaign.data.name, description: campaign.data.desc, expires: campaign.inviteExpires }
}

export async function listCampaignAgents(db, user, campaignId) {
  const campaign = await getCampaign(db, user, campaignId)
  const agents = await db.collection('records').find({ kind: 'agents', _id: { $in: campaign.data.users } },
    { projection: { owner: 1, 'data.caractheristics.name': 1, 'data.caractheristics.player-name': 1, 'data.class': 1, 'data.rank': 1 } }).toArray()
  const summaries = new Map(agents.map((agent) => [agent._id, {
    _id: agent._id, owner: agent.owner,
    data: { caractheristics: { name: agent.data.caractheristics.name,
      'player-name': agent.data.caractheristics['player-name'] }, class: agent.data.class, rank: agent.data.rank },
  }]))
  return campaign.data.users.map((id) => summaries.get(id)).filter(Boolean)
}

export async function createInvite(db, user, campaignId) {
  const campaign = await getCampaign(db, user, campaignId)
  if (campaign.owner !== user) fail(403, 'Apenas o mestre pode convidar')
  const code = token()
  const expires = new Date(Date.now() + 86400000)
  await db.collection('records').updateOne(
    { _id: campaignId, kind: 'campaigns' },
    { $set: { inviteHash: digest(code), inviteExpires: expires }, $inc: { revision: 1 } },
  )
  return { code, expires, campaign: campaignId }
}

export async function getShield(db, user, campaignId) {
  const campaign = await getCampaign(db, user, campaignId)
  if (campaign.owner !== user) fail(403, 'Apenas o mestre pode consultar o escudo')
  const records = db.collection('records')
  const events = db.collection('events')
  const [agents, rolls, combats] = await Promise.all([
    records.find({ kind: 'agents', _id: { $in: campaign.data.users } }).toArray(),
    events.find({ campaign: campaignId, type: 'rolls' }).sort({ _id: -1 }).limit(30).toArray(),
    events.find({ campaign: campaignId, type: 'combats' }).sort({ _id: -1 }).limit(10).toArray(),
  ])
  return { campaign: visible(campaign), agents, rolls, combats }
}

export async function addAgent(db, user, campaignId, input) {
  const { agent } = joinedAgent.parse(input)
  const records = db.collection('records')
  await db.client.withSession((session) => session.withTransaction(async () => {
    const campaign = await getCampaign(db, user, campaignId, session)
    if (campaign.architect) await enrollArchitectPlayer(db, campaign, user, agent, session)
    const users = ids.parse([...new Set([...campaign.data.users, agent])])
    await validateRefs(
      records, 'campaigns',
      { users: [agent], enemies: [], allies: [], locals: [], dates: [] },
      user, null, session,
    )
    if (campaign.data.users.includes(agent)) return
    const result = await records.updateOne(
      { _id: campaignId, kind: 'campaigns', ...member(user) },
      { $set: { 'data.users': users }, $inc: { revision: 1 } },
      { session },
    )
    if (!result.matchedCount) fail(404, 'Campanha indisponível')
  }))
}

export async function listEvents(db, user, campaignId, type) {
  await getCampaign(db, user, campaignId)
  return db.collection('events').find({ campaign: campaignId, type })
    .sort({ _id: -1 }).limit(100).toArray()
}

export async function createCombat(db, user, campaignId, input) {
  const campaign = await getCampaign(db, user, campaignId)
  if (campaign.owner !== user) fail(403, 'Apenas o mestre pode criar combates')
  const data = combat.parse(input)
  if (!data.threats.every((threat) => campaign.data.enemies.includes(threat)))
    fail(422, 'Selecione ameaças da campanha')
  const foes = await db.collection('records')
    .find({ kind: 'threats', _id: { $in: data.threats } }).toArray()
  if (foes.length !== data.threats.length) fail(409, 'Ameaça indisponível')
  const event = {
    _id: newId(), campaign: campaignId, type: 'combats', name: data.name,
    created: new Date(), threats: foes.map((threat) => ({ id: threat._id, sheet: threat.data })),
  }
  await db.collection('events').insertOne(event)
  return event
}

export async function createRoll(db, user, campaignId, input) {
  const campaign = await getCampaign(db, user, campaignId)
  const data = roll.parse(input)
  if (!campaign.data.users.includes(data.agent)) fail(422, 'Agente fora da campanha')
  const agent = await db.collection('records').findOne({ _id: data.agent, kind: 'agents' })
  if (!agent || (campaign.owner !== user && agent.owner !== user))
    fail(403, 'Sem acesso à rolagem')
  const group = data.group === 'attack' ? 'lasts' : data.group
  if (data.group === 'attack' && !['fight', 'acuracy'].includes(data.key))
    fail(422, 'Ataque usa fight ou acuracy')
  const values = agent.data.habilities[group]
  if (!Object.hasOwn(values, data.key)) fail(422, 'Habilidade inválida')
  const die = randomInt(1, 21)
  const bonus = values[data.key]
  const event = {
    _id: newId(), campaign: campaignId, type: 'rolls', ...data,
    die, bonus, total: die + bonus, by: user, created: new Date(),
  }
  await db.collection('events').insertOne(event)
  return event
}
