import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { campaigns } from '../models/campaign.model.js'
import { newId } from '../utils/records.js'
import { validateRefs } from '../utils/references.js'
import { fail } from '../utils/errors.js'
import { architectConfig, selectedModel } from './config.js'
import { createSchema, actionSchema, commandSchema, resolveSchema, chatSchema, settingsSchema, manualUsageSchema, validateNarrative } from './schemas.js'
import { transaction, loadCampaign, lockState, rateLimit } from './store.js'
import { characterFromAgent, initialWorld, prepareRound, validatePlayerAction, applyNarrative, rewardCharacter } from './engine.js'
import { createProvider, schemaBytes } from './providers.js'
import { buildContext } from './context.js'
import { initializeBudget, reserveUsage, settleUsage, usageReport, reconcileKnownUsage } from './budget.js'
import { OAuthConnection } from './oauth.js'

const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const roundKey = (campaign, round) => `${campaign}:${round}`
export const ready = (game, round, actions, now = new Date()) => game.settings.mode !== 'sync'
  ? actions.length > 0 : round.expected.every((user) => actions.some((action) => action.user === user)) ||
    game.settings.absentPolicy === 'skip' && round.deadline <= now

async function replay(db, user, requestId, operation, input, session) {
  const previous = await db.collection('architect_requests').findOne({ user, requestId }, { session })
  if (!previous) return null
  if (previous.operation !== operation || previous.digest !== digest(input)) fail(409, 'Chave de idempotência reutilizada para outra operação.')
  return previous
}
async function remember(db, user, requestId, operation, input, result, session) {
  await db.collection('architect_requests').insertOne({ _id: newId(), user, requestId, operation, digest: digest(input), result, created: new Date() }, { session })
}
async function snapshotAgent(db, user, agent, session) {
  const record = await db.collection('records').findOne({ _id: agent, owner: user, kind: 'agents' }, { session })
  if (!record) fail(422, 'Selecione um agente próprio.')
  const objects = await db.collection('records').find({ kind: 'objects', owner: user,
    _id: { $in: record.data.habilities['atained-objects'] ?? [] } }, { session }).toArray()
  return characterFromAgent(record, objects)
}
async function insertRound(db, game, session) {
  await db.collection('architect_rounds').insertOne({ _id: roundKey(game._id, game.round), campaign: game._id,
    number: game.round, status: 'open', expected: game.characters.map(({ user }) => user),
    deadline: new Date(Date.now() + game.settings.roundSeconds * 1000), lease: null, leaseUntil: null,
    attemptCount: 0, prepared: null, receipt: null, error: null }, { session })
}
async function audit(db, campaign, user, command, detail, session) {
  await db.collection('architect_events').insertOne({ _id: newId(), campaign, type: 'system', visibility: 'public',
    text: detail, command, user, created: new Date() }, { session })
}
export async function createArchitectCampaign(db, user, input, config = architectConfig()) {
  const body = createSchema.parse(input)
  if (body.settings.maxPlayers > config.AI_MAX_PLAYERS) fail(422, 'Quantidade de jogadores acima do limite do servidor.')
  await rateLimit(db, `create:${user}`, 10)
  const campaign = await transaction(db, async (session) => {
    const previous = await replay(db, user, body.requestId, 'create', body, session)
    if (previous) return previous.result
    const character = await snapshotAgent(db, user, body.agent, session), _id = newId()
    const data = campaigns.parse({ name: body.name, desc: body.description, start: new Date().toISOString(),
      end: new Date('2100-01-01').toISOString(), dificulty: { level: body.settings.difficulty, 'rolling-minimum-level': 8 + body.settings.difficulty * 2 },
      users: [body.agent], enemies: [], allies: [], locals: [], dates: [], extras: {} })
    await validateRefs(db.collection('records'), 'campaigns', data, user, null, session)
    await db.collection('records').insertOne({ _id, kind: 'campaigns', owner: user, members: [], data, revision: 0, architect: true }, { session })
    const game = { _id, owner: user, settings: body.settings, version: 0, round: 1, paused: false,
      characters: [character], world: initialWorld(), created: new Date() }
    await db.collection('architect_sessions').insertOne(game, { session })
    await insertRound(db, game, session)
    await audit(db, _id, user, 'create', 'Campanha The Architect criada. O grupo pode enviar sua primeira ação.', session)
    await remember(db, user, body.requestId, 'create', body, _id, session)
    return _id
  })
  return { _id: campaign }
}

// Called inside the existing invitation/add-agent transaction. Ordinary campaigns
// never touch Architect collections, preserving their contract and fixtures.
export async function enrollArchitectPlayer(db, campaign, user, agent, session) {
  const game = await db.collection('architect_sessions').findOne({ _id: campaign._id }, { session })
  if (!game) fail(503, 'Estado narrativo indisponível.')
  const existing = game.characters.find((character) => character.user === user)
  if (existing) { if (existing.agent !== agent) fail(422, 'Cada jogador usa um único agente nesta campanha.'); return }
  if (game.characters.length >= game.settings.maxPlayers) fail(409, 'Todas as vagas desta campanha estão ocupadas.')
  const round = await db.collection('architect_rounds').findOne({ _id: roundKey(game._id, game.round) }, { session })
  if (round.status !== 'open') fail(409, 'Aguarde a conclusão ou recuperação da rodada para alterar participantes.')
  const archived = await db.collection('architect_departures').findOne({ _id: `${game._id}:${user}` }, { session })
  if (archived && archived.character.agent !== agent) fail(422, 'Ao retornar, selecione o mesmo agente para preservar seu estado de jogo.')
  const character = archived?.character ?? await snapshotAgent(db, user, agent, session)
  await lockState(db, game._id, game.version, session)
  await db.collection('architect_sessions').updateOne({ _id: game._id }, { $set: { characters: [...game.characters, character] } }, { session })
  await db.collection('architect_rounds').updateOne({ _id: round._id }, { $set: { expected: [...round.expected, user], prepared: null } }, { session })
  await db.collection('architect_actions').updateOne({ campaign: game._id, round: game.round, user, inactive: true }, { $set: { inactive: false } }, { session })
  await audit(db, game._id, user, 'join', `${character.name} entrou na campanha.`, session)
}
export async function detachArchitectPlayer(db, campaign, user, session) {
  const game = await db.collection('architect_sessions').findOne({ _id: campaign._id }, { session })
  const round = await db.collection('architect_rounds').findOne({ _id: roundKey(game._id, game.round) }, { session })
  if (round.status !== 'open') fail(409, 'Aguarde a conclusão ou recuperação da rodada para alterar participantes.')
  if (user === game.owner) fail(422, 'O administrador não pode abandonar sua campanha.')
  const character = game.characters.find((character) => character.user === user)
  if (character) await db.collection('architect_departures').updateOne({ _id: `${game._id}:${user}` },
    { $set: { character, round: game.round, created: new Date() } }, { upsert: true, session })
  await lockState(db, game._id, game.version, session)
  await db.collection('architect_sessions').updateOne({ _id: game._id }, { $set: {
    characters: game.characters.filter((character) => character.user !== user),
    'world.pendingChecks': game.world.pendingChecks.filter(({ agent }) => agent !== game.characters.find((character) => character.user === user)?.agent),
  } }, { session })
  await db.collection('architect_rounds').updateOne({ _id: round._id }, { $set: { expected: round.expected.filter((id) => id !== user), prepared: null } }, { session })
  await db.collection('architect_actions').updateOne({ campaign: game._id, round: game.round, user }, { $set: { inactive: true } }, { session })
  await audit(db, game._id, user, 'leave', 'Um participante saiu da campanha; suas ações históricas foram preservadas.', session)
}
export async function leaveArchitectCampaign(db, user, campaign) {
  await transaction(db, async (session) => {
    const record = await loadCampaign(db, user, campaign, session)
    await detachArchitectPlayer(db, record, user, session)
    const agents = await db.collection('records').find({ kind: 'agents', owner: user, _id: { $in: record.data.users } }, { session }).toArray()
    await db.collection('records').updateOne({ _id: campaign }, { $pull: { members: user, 'data.users': { $in: agents.map(({ _id }) => _id) } }, $inc: { revision: 1 } }, { session })
  })
}

export async function campaignView(db, user, campaign, query = {}, config = architectConfig()) {
  const record = await loadCampaign(db, user, campaign)
  const game = await db.collection('architect_sessions').findOne({ _id: campaign })
  const round = await db.collection('architect_rounds').findOne({ _id: roundKey(campaign, game.round) })
  const before = query.before ? z.string().regex(/^[a-f0-9]{24}$/).parse(query.before) : null
  const [events, actions, snapshots] = await Promise.all([
    db.collection('architect_events').find({ campaign, ...(before ? { _id: { $lt: before } } : {}),
      $or: [{ visibility: 'public' }, { visibility: 'private', recipients: user }] }).sort({ _id: -1 }).limit(51).toArray(),
    db.collection('architect_actions').find({ campaign, round: game.round, inactive: { $ne: true } }).toArray(),
    record.owner === user ? db.collection('architect_snapshots').find({ campaign }, { projection: { _id: 1, round: 1, created: 1 } }).sort({ round: -1 }).limit(20).toArray() : [],
  ])
  const characters = game.characters.map((character) => character.user === user ? character :
    { agent: character.agent, user: character.user, name: character.name, class: character.class, hp: character.hp,
      maxHp: character.maxHp, energy: character.energy, maxEnergy: character.maxEnergy, level: character.level })
  return { _id: campaign, name: record.data.name, description: record.data.desc, owner: record.owner, canManage: record.owner === user,
    version: game.version, round: { number: game.round, status: round.status, deadline: round.deadline,
      submitted: actions.map(({ user }) => user), expected: round.expected, ready: ready(game, round, actions),
      ownAction: actions.find((action) => action.user === user) ?? null, error: round.error,
      recoverable: ['failed', 'uncertain'].includes(round.status) || round.status === 'processing' && round.leaseUntil < new Date() ||
        round.status === 'open' && !!round.prepared && !!round.error },
    paused: game.paused, settings: { ...game.settings, ...(record.owner === user ? {} : { monthlyBudgetUsd: undefined }) },
    characters, ownAgent: game.characters.find((character) => character.user === user)?.agent,
    world: { ...game.world, permanentMemory: undefined }, provider: config.AI_PROVIDER,
    events: events.slice(0, 50).reverse(), before: events.length > 50 ? events[49]._id : null,
    snapshots: snapshots.map(({ _id, round, created }) => ({ _id, round, created })),
  }
}

export async function sendChat(db, user, campaign, input, config = architectConfig()) {
  const body = chatSchema.parse(input)
  await loadCampaign(db, user, campaign)
  await rateLimit(db, `chat:${user}`, 30, 60000)
  await transaction(db, async (session) => {
    await loadCampaign(db, user, campaign, session)
    if (await replay(db, user, body.requestId, 'chat:' + campaign, body, session)) return
    await db.collection('architect_events').insertOne({ _id: newId(), campaign, type: 'chat', visibility: 'public',
      user, text: body.text, created: new Date() }, { session })
    await remember(db, user, body.requestId, 'chat:' + campaign, body, true, session)
  })
  return campaignView(db, user, campaign, {}, config)
}
export async function sendAction(db, user, campaign, input, options = {}) {
  const config = options.config ?? architectConfig(), body = actionSchema.parse(input)
  await loadCampaign(db, user, campaign)
  await rateLimit(db, `action:${user}`, config.AI_MAX_ACTIONS_PER_PLAYER_HOUR)
  await transaction(db, async (session) => {
    await loadCampaign(db, user, campaign, session)
    if (await replay(db, user, body.requestId, 'action:' + campaign, body, session)) return
    const game = await db.collection('architect_sessions').findOne({ _id: campaign }, { session })
    const round = await db.collection('architect_rounds').findOne({ _id: roundKey(campaign, game.round) }, { session })
    if (game.paused || round.status !== 'open' || body.round !== game.round) fail(409, 'A rodada não está aberta para ações.')
    validatePlayerAction(game.characters.find((character) => character.user === user), body, game.world)
    if (await db.collection('architect_actions').findOne({ campaign, round: game.round, user, inactive: { $ne: true } }, { session }))
      fail(409, 'Você já enviou sua ação nesta rodada.')
    // Version increments serialize simultaneous submissions; a player's action can
    // merge with another player's action in the SAME still-open round.
    if (body.version > game.version) fail(409, 'Versão da campanha inválida.')
    await lockState(db, campaign, game.version, session)
    await db.collection('architect_actions').insertOne({ _id: newId(), campaign, user, agent: game.characters.find((c) => c.user === user).agent,
      ...body, created: new Date() }, { session })
    await remember(db, user, body.requestId, 'action:' + campaign, body, true, session)
  })
  const view = await campaignView(db, user, campaign, {}, config)
  if (view.round.number === body.round && view.round.status === 'open' && view.round.ready) {
    try { return await resolveRound(db, user, campaign, { requestId: digest(['auto', user, body.requestId]).slice(0, 40), version: view.version }, options) }
    catch (error) { return { ...await campaignView(db, user, campaign, {}, config), resolutionError: error.message } }
  }
  return view
}

export async function resolveRound(db, user, campaign, input, options = {}) {
  const config = options.config ?? architectConfig(), body = resolveSchema.parse(input), now = new Date()
  const record = await loadCampaign(db, user, campaign)
  await rateLimit(db, `resolve:${user}`, 12, 60000)
  await reconcileKnownUsage(db, record.owner)
  await initializeBudget(db, campaign, now)
  const claim = await transaction(db, async (session) => {
    await loadCampaign(db, user, campaign, session)
    if (await replay(db, user, body.requestId, 'resolve:' + campaign, body, session)) return null
    const game = await db.collection('architect_sessions').findOne({ _id: campaign }, { session })
    const round = await db.collection('architect_rounds').findOne({ _id: roundKey(campaign, game.round) }, { session })
    if (game.paused) fail(409, 'A geração está pausada; chat e histórico permanecem disponíveis.')
    if (round.status !== 'open') fail(409, 'Rodada em processamento ou aguardando recuperação. Não repetiremos a chamada.')
    const actions = await db.collection('architect_actions').find({ campaign, round: game.round, inactive: { $ne: true } }, { session }).sort({ created: 1, _id: 1 }).toArray()
    if (!ready(game, round, actions, now)) fail(409, 'Aguardando as ações do grupo ou o prazo da rodada.')
    if (body.version > game.version) fail(409, 'Versão de campanha inválida.')
    if (config.AI_PROVIDER === 'chatgpt' && !config.AI_OAUTH_MULTIPLAYER_APPROVED &&
      (game.characters.length > 1 || user !== record.owner)) fail(403, 'Uso de assinatura para ações de outros jogadores exige autorização específica. Configure o provedor API ou jogue individualmente.')
    if (round.attemptCount >= config.AI_MAX_CALLS_PER_ROUND) fail(409, 'Limite de chamadas da rodada atingido. Use recuperação determinística.')
    const model = selectedModel(game.settings.tier, config)
    const reservation = await reserveUsage(db, game, record.owner, model, config.AI_PROVIDER, config, session, now)
    await lockState(db, campaign, game.version, session)
    const prepared = round.prepared ?? prepareRound(game, actions, options.randomDie)
    const lease = randomUUID()
    await db.collection('architect_rounds').updateOne({ _id: round._id, status: 'open' }, { $set: {
      status: 'processing', phase: 'preparing', prepared, lease, leaseUntil: new Date(now.getTime() + 180000),
      reservation: reservation._id, error: null,
    } }, { session })
    if ((game.round === 1 || game.round % config.AI_SNAPSHOT_INTERVAL === 0) &&
      !await db.collection('architect_snapshots').findOne({ campaign, round: game.round }, { session }))
      await db.collection('architect_snapshots').insertOne({ _id: newId(), campaign, round: game.round,
        world: game.world, characters: game.characters, created: now }, { session })
    await remember(db, user, body.requestId, 'resolve:' + campaign, body, game.round, session)
    return { game, actions, prepared, lease, model, reservation, round: round._id }
  }).catch(async (error) => {
    if ([429, 503, 403].includes(error.status)) {
      const game = await db.collection('architect_sessions').findOne({ _id: campaign })
      if (game) await db.collection('architect_rounds').updateOne({ _id: roundKey(campaign, game.round), status: 'open' }, { $set: { error: error.message } })
    }
    throw error
  })
  if (!claim) return campaignView(db, user, campaign, {}, config)
  let sent = false, received = null
  try {
    const provider = options.provider ?? createProvider(config, db, record.owner)
    const recent = await db.collection('architect_events').find({ campaign, visibility: 'public', type: 'narration' }).sort({ _id: -1 }).limit(3).toArray()
    const relevantMemories = await db.collection('architect_memories').find({ campaign, visibility: 'public', layer: 'permanent',
      $or: [{ location: claim.prepared.world.location }, { npcIds: { $in: claim.prepared.world.npcs.slice(-10).map(({ id }) => id) } }] })
      .sort({ _id: -1 }).limit(6).toArray()
    const context = buildContext(claim.game, claim.prepared, claim.actions, recent, config, schemaBytes, relevantMemories)
    const request = await provider.prepare({ ...context, model: claim.model })
    // No automatic retries after this durable marker: timeout/worker death is ambiguous.
    const marked = await db.collection('architect_rounds').updateOne({ _id: claim.round, lease: claim.lease, status: 'processing' },
      { $set: { phase: 'sent' }, $inc: { attemptCount: 1 } })
    if (!marked.matchedCount) fail(409, 'A rodada foi recuperada por outro processo.')
    sent = true
    received = await provider.generate(request)
    const output = validateNarrative(received.output, claim.game)
    const saved = await db.collection('architect_rounds').updateOne({ _id: claim.round, lease: claim.lease, status: 'processing' },
      { $set: { receipt: { output, usage: received.usage, responseId: received.responseId }, phase: 'received' } })
    if (!saved.matchedCount) fail(409, 'O resultado chegou após a recuperação da rodada; a cobrança foi registrada.')
    await finishRound(db, campaign, claim.round, claim.lease)
    await settleUsage(db, claim.reservation._id, received.usage, 'completed', received.responseId)
  } catch (error) {
    await settleUsage(db, claim.reservation._id, received?.usage ?? error.usage ?? (sent ? null : { input: 0, output: 0, cached: 0, reasoning: 0 }),
      sent ? 'failed' : 'not_sent', received?.responseId)
    if (error.limited && config.AI_PROVIDER === 'chatgpt') await db.collection('architect_connections').updateOne({ _id: record.owner }, { $set: { blocked: true } })
    const current = await db.collection('architect_rounds').findOne({ _id: claim.round })
    if (current?.status === 'processing' && current.lease === claim.lease) {
      // A valid persisted receipt is recoverable without another model call.
      await db.collection('architect_rounds').updateOne({ _id: claim.round, lease: claim.lease }, { $set: {
        status: sent ? 'failed' : 'open', lease: null, error: sent ? 'A geração não foi aplicada. O administrador pode recuperar a rodada sem nova chamada.' : error.message,
      } })
    }
    fail(error.status ?? 503, sent ? 'Geração interrompida ou inválida. Ações e dados foram preservados para recuperação.' : error.message)
  }
  return campaignView(db, user, campaign, {}, config)
}

async function finishRound(db, campaign, key, lease, recovered = false) {
  await transaction(db, async (session) => {
    const round = await db.collection('architect_rounds').findOne({ _id: key }, { session })
    if (round.status === 'resolved') return
    if (!recovered && (round.lease !== lease || round.status !== 'processing')) fail(409, 'A rodada mudou antes da conclusão.')
    const game = await db.collection('architect_sessions').findOne({ _id: campaign }, { session })
    if (game.round !== round.number || !round.prepared) fail(409, 'Estado incompatível com a recuperação.')
    const output = round.receipt?.output
    const world = output ? applyNarrative(round.prepared, output, game.round, game.settings.difficulty) : round.prepared.world
    await lockState(db, campaign, game.version, session)
    const updated = { ...game, characters: round.prepared.characters, world, round: game.round + 1 }
    await db.collection('architect_sessions').updateOne({ _id: campaign }, { $set: { characters: updated.characters, world, round: updated.round } }, { session })
    await db.collection('architect_events').insertOne({ _id: newId(), campaign, round: game.round, type: 'narration', visibility: 'public',
      narration: output?.narration ?? 'Rodada recuperada pelo servidor sem nova geração de IA. Confira abaixo os resultados determinísticos.',
      npcDialogues: output?.npcDialogues ?? [], outcomes: round.prepared.outcomes,
      nextActions: output?.nextActions ?? [], created: new Date(), recovered }, { session })
    if (output) await persistMemories(db, campaign, game.round, world, output, session)
    await db.collection('architect_rounds').updateOne({ _id: key }, { $set: { status: 'resolved', prepared: null, lease: null, leaseUntil: null, resolved: new Date() } }, { session })
    await insertRound(db, updated, session)
  })
}

async function persistMemories(db, campaign, round, world, output, session) {
  for (const event of [...output.privateEvents, ...output.memoryUpdates.filter(({ layer }) => layer === 'private')])
    await db.collection('architect_events').insertOne({ _id: newId(), campaign, round, type: 'private', visibility: 'private',
      recipients: event.recipients, text: event.text, created: new Date() }, { session })
  for (const entry of output.memoryUpdates) await db.collection('architect_memories').insertOne({
    _id: newId(), campaign, round, ...entry, visibility: entry.layer === 'private' ? 'private' : 'public',
    location: world.location, npcIds: output.npcDialogues.map(({ npcId }) => npcId), created: new Date(),
  }, { session })
}

export async function adminCommand(db, user, campaign, input, config = architectConfig()) {
  const body = commandSchema.parse(input)
  await loadCampaign(db, user, campaign, undefined, true)
  await rateLimit(db, `admin:${user}`, 20, 60000)
  let toSettle = null
  await transaction(db, async (session) => {
    await loadCampaign(db, user, campaign, session, true)
    if (await replay(db, user, body.requestId, 'admin:' + campaign, body, session)) return
    const game = await db.collection('architect_sessions').findOne({ _id: campaign }, { session })
    const round = await db.collection('architect_rounds').findOne({ _id: roundKey(campaign, game.round) }, { session })
    if (body.version !== game.version) fail(409, 'A campanha mudou. Atualize a tela.')
    if (round.status === 'processing' && round.leaseUntil > new Date()) fail(409, 'Aguarde o processamento atual antes de administrar a campanha.')
    if (round.prepared && ['reward', 'reveal', 'next-arc'].includes(body.command))
      fail(409, 'Recupere a rodada preparada antes de alterar o estado narrativo.')
    await lockState(db, campaign, game.version, session)
    if (body.command === 'pause' || body.command === 'resume') {
      await db.collection('architect_sessions').updateOne({ _id: campaign }, { $set: { paused: body.command === 'pause' } }, { session })
    } else if (body.command === 'restore') {
      const snapshot = await db.collection('architect_snapshots').findOne({ _id: body.snapshot, campaign }, { session })
      if (!snapshot) fail(404, 'Snapshot indisponível.')
      if (digest(snapshot.characters.map(({ user }) => user).sort()) !== digest(game.characters.map(({ user }) => user).sort()))
        fail(409, 'O grupo mudou desde este snapshot. A restauração não pode reincluir participantes removidos.')
      await db.collection('architect_rounds').updateOne({ _id: round._id }, { $set: { status: 'restored', prepared: null, lease: null } }, { session })
      const restored = { ...game, world: snapshot.world, characters: snapshot.characters, round: game.round + 1 }
      await db.collection('architect_sessions').updateOne({ _id: campaign }, { $set: { world: restored.world, characters: restored.characters, round: restored.round } }, { session })
      await insertRound(db, restored, session)
      if (round.reservation) toSettle = round.reservation
    } else if (body.command === 'reveal') {
      if (!body.text) fail(422, 'Informe a descoberta que será compartilhada.')
      await db.collection('architect_events').insertOne({ _id: newId(), campaign, type: 'discovery', visibility: 'public',
        text: body.text, user, created: new Date() }, { session })
      await db.collection('architect_sessions').updateOne({ _id: campaign }, { $set: {
        'world.permanentMemory': [...game.world.permanentMemory, { round: game.round, text: body.text }].slice(-40),
      } }, { session })
    } else if (body.command === 'reward') {
      const quest = game.world.quests.find(({ id }) => id === body.target && !id.startsWith('__'))
      if (!quest || quest.status !== 'completed' || quest.rewarded) fail(422, 'Missão não concluída ou recompensa já entregue.')
      quest.rewarded = true
      for (const character of game.characters) rewardCharacter(character)
      await db.collection('architect_sessions').updateOne({ _id: campaign }, { $set: { characters: game.characters, world: game.world } }, { session })
    } else if (body.command === 'next-arc') {
      if (round.status !== 'open') fail(409, 'Conclua a rodada antes de iniciar outro arco.')
      await db.collection('architect_sessions').updateOne({ _id: campaign }, { $inc: { 'world.arc': 1, 'world.chapter': 1 } }, { session })
    } else if (body.command === 'recover') {
      if (!round.prepared || !['open', 'failed', 'uncertain', 'processing'].includes(round.status) || round.status === 'open' && !round.error)
        fail(409, 'Não há rodada incompleta a recuperar.')
      const output = round.receipt?.output
      const world = output ? applyNarrative(round.prepared, output, game.round, game.settings.difficulty) : round.prepared.world
      const recovered = { ...game, world, characters: round.prepared.characters, round: game.round + 1 }
      await db.collection('architect_sessions').updateOne({ _id: campaign }, { $set: { world, characters: recovered.characters, round: recovered.round } }, { session })
      await db.collection('architect_events').insertOne({ _id: newId(), campaign, round: game.round, type: 'narration', visibility: 'public',
        narration: output?.narration ?? 'Rodada recuperada sem nova chamada de IA.', npcDialogues: output?.npcDialogues ?? [],
        outcomes: round.prepared.outcomes, nextActions: output?.nextActions ?? [], recovered: true, created: new Date() }, { session })
      if (output) await persistMemories(db, campaign, game.round, world, output, session)
      await db.collection('architect_rounds').updateOne({ _id: round._id }, { $set: { status: 'resolved', prepared: null, lease: null, leaseUntil: null } }, { session })
      await insertRound(db, recovered, session)
      if (round.reservation) toSettle = round.reservation
    }
    const labels = { pause: 'pausa da geração', resume: 'retomada da geração', restore: 'restauração de estado',
      reveal: 'compartilhamento de descoberta', reward: 'aprovação de recompensa', recover: 'recuperação de rodada', 'next-arc': 'início de novo arco' }
    await audit(db, campaign, user, body.command, `Administrador executou ${labels[body.command]}. O histórico e o consumo anterior foram preservados.`, session)
    await remember(db, user, body.requestId, 'admin:' + campaign, body, true, session)
  })
  if (toSettle) {
    const round = await db.collection('architect_rounds').findOne({ reservation: toSettle })
    await settleUsage(db, toSettle, round?.receipt?.usage ?? null, 'recovered', round?.receipt?.responseId)
  }
  return campaignView(db, user, campaign, {}, config)
}

export async function changeSettings(db, user, campaign, input, config = architectConfig()) {
  const body = z.object({ requestId: z.string().min(16).max(80), version: z.number().int().nonnegative(), settings: settingsSchema }).strict().parse(input)
  if (body.settings.maxPlayers > config.AI_MAX_PLAYERS) fail(422, 'Número de jogadores acima do limite do servidor.')
  await transaction(db, async (session) => {
    await loadCampaign(db, user, campaign, session, true)
    if (await replay(db, user, body.requestId, 'settings:' + campaign, body, session)) return
    const game = await db.collection('architect_sessions').findOne({ _id: campaign }, { session })
    const round = await db.collection('architect_rounds').findOne({ _id: roundKey(campaign, game.round) }, { session })
    if (round.status !== 'open' || game.version !== body.version) fail(409, 'Atualize a tela e aguarde uma rodada aberta.')
    if (body.settings.maxPlayers < game.characters.length) fail(422, 'Remova participantes antes de reduzir as vagas.')
    if (await db.collection('architect_actions').countDocuments({ campaign, round: game.round, inactive: { $ne: true } }, { session }))
      fail(409, 'Não altere as regras depois de receber ações nesta rodada.')
    await lockState(db, campaign, body.version, session)
    await db.collection('architect_sessions').updateOne({ _id: campaign }, { $set: { settings: body.settings } }, { session })
    await db.collection('architect_rounds').updateOne({ _id: round._id }, { $set: { deadline: new Date(Date.now() + body.settings.roundSeconds * 1000), prepared: null } }, { session })
    await audit(db, campaign, user, 'settings', 'Configurações narrativas atualizadas.', session)
    await remember(db, user, body.requestId, 'settings:' + campaign, body, true, session)
  })
  return campaignView(db, user, campaign, {}, config)
}
export async function reportUsage(db, user, campaign, config = architectConfig()) {
  const record = await loadCampaign(db, user, campaign, undefined, true)
  return usageReport(db, campaign, record.owner, config)
}
export async function saveManualUsage(db, user, input, config = architectConfig()) {
  const body = manualUsageSchema.parse(input)
  await rateLimit(db, `manual-usage:${user}`, 20)
  await db.collection('architect_connections').updateOne({ _id: user }, { $set: { manualUsage: { ...body, recorded: new Date(), source: 'owner_observation' } } }, { upsert: true })
  await db.collection('architect_calibrations').insertOne({ _id: newId(), user, ...body, created: new Date() })
  return new OAuthConnection(db, config).status(user)
}
