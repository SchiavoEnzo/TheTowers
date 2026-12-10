import { schemas } from '../models/index.js'
import { fail } from '../utils/errors.js'
import { member, newId, visible } from '../utils/records.js'
import { validateRefs } from '../utils/references.js'
import { listQuery } from '../utils/query.js'
import { prepareNewAgent } from './agent-class.service.js'
import { applyCharacterRules, characterKinds } from '../models/character-rules.js'
import { isCharacterRulesExempt } from '../database/character-rules.migration.js'
import { applyCharacterProgression } from './character-progression.service.js'
import { promoneBets } from '../models/super-ability.model.js'
import { applySuperAbilityProgression } from './super-ability.service.js'
import { isDeepStrictEqual } from 'node:util'
import { storedObjects } from '../models/object.model.js'
import { moneyCreations } from '../models/money.model.js'
import { createCharacterMoneyType } from './money.service.js'
import { checkRevision, requireRevision, revisionConflict, revisionFilter } from '../utils/revision.js'

function accessFilter(kind, user) {
  return kind === 'campaigns' ? { kind, ...member(user) } : { kind, owner: user }
}

export async function getRecord(db, user, kind, key) {
  const records = db.collection('records')
  let document = await records.findOne({ ...accessFilter(kind, user), _id: key })
  if (
    !document && kind === 'agents' &&
    await records.findOne({ kind: 'campaigns', 'data.users': key, ...member(user) })
  ) document = await records.findOne({ kind, _id: key })
  if (!document) fail(404, 'Registro indisponível')
  return isCharacterRulesExempt(db, key) ? { ...visible(document), characterRulesExempt: true } : visible(document)
}

export async function listRecords(db, user, kind, query) {
  const filter = { ...accessFilter(kind, user), ...listQuery(kind, query) }
  const documents = await db.collection('records').find(filter)
    .sort({ _id: -1 }).limit(100).toArray()
  return documents.map(visible)
}

function validateInventory(data, previous) {
  const legacy = [...(previous?.habilities.extras.dossier?.inventory ?? [])]
  for (const entry of data.habilities.extras.dossier?.inventory ?? []) {
    const { name, description, ...object } = entry
    if (entry.category !== undefined && entry.weight !== undefined) continue
    // The dossier derives these aliases for existing structured objects.
    const matching = legacy.findIndex((saved) => {
      const { name: savedName, description: savedDescription, ...stored } = saved
      return (stored.caractheristics?.name ?? savedName) === (object.caractheristics?.name ?? name) &&
        (stored.caractheristics?.desc ?? savedDescription ?? '') === (object.caractheristics?.desc ?? description ?? '') &&
        isDeepStrictEqual(stored, object)
    })
    if (matching < 0) fail(422, 'Informe a categoria e o peso dos objetos do inventário.')
    legacy.splice(matching, 1)
  }
}

export async function saveRecord(db, user, kind, input, key, { copyingTemplate = false, expectedRevision } = {}) {
  if (key) requireRevision(expectedRevision)
  const character = characterKinds.includes(kind)
  const submitted = character && input && { ...input }
  const bets = character ? promoneBets.parse(input?.promoneBets ?? []) : []
  const coins = character ? moneyCreations.parse(input?.moneyCreations ?? []) : []
  if (submitted) {
    delete submitted.promoneBets
    delete submitted.moneyCreations
  }
  const payload = character ? submitted : input
  const schema = copyingTemplate && kind === 'objects' ? storedObjects : schemas[kind]
  const parsed = kind === 'agents' && !key ? prepareNewAgent(payload) : schema.parse(payload)
  if (coins.length && (!key || coins.some(({ id }) => !Object.hasOwn(parsed.habilities['money-balances'] ?? {}, id))))
    fail(422, 'Informe a quantidade das novas moedas da ficha.')
  const records = db.collection('records')
  const own = { kind, owner: user }
  return db.client.withSession((session) => session.withTransaction(async () => {
    const previous = key && await records.findOne({ ...own, _id: key }, { session })
    if (key && !previous) fail(404, 'Registro indisponível')
    if (key) checkRevision(previous, expectedRevision)
    if (previous?.architect && !isDeepStrictEqual(parsed.users, previous.data.users))
      fail(422, 'Gerencie os jogadores de The Architect pelos convites e participantes da campanha.')
    let data = parsed
    if (character && !copyingTemplate) validateInventory(data, previous?.data)
    if (characterKinds.includes(kind)) {
      const progressed = applyCharacterProgression(parsed, previous?.data, input.atributes, { agent: kind === 'agents' })
      applySuperAbilityProgression(progressed.data, previous?.data, bets)
      data = isCharacterRulesExempt(db, key) ? progressed.data : applyCharacterRules(progressed.data, progressed.submittedAttributes)
    }
    for (const { id, creation } of coins) await createCharacterMoneyType(db, user, key, id, creation, session)
    await validateRefs(records, kind, data, user, previous, session)
    if (key) {
      const revision = expectedRevision + 1
      const result = await records.updateOne({ ...own, _id: key, ...revisionFilter(expectedRevision) },
        { $set: { data, revision } }, { session })
      if (result?.matchedCount === 0) revisionConflict()
      return { _id: key, data, revision }
    }
    const document = { _id: newId(), ...own, data, revision: 0 }
    if (kind === 'campaigns') document.members = []
    await records.insertOne(document, { session })
    return document
  }))
}

export async function deleteRecord(db, user, kind, key, expectedRevision) {
  requireRevision(expectedRevision)
  const records = db.collection('records')
  const own = { kind, owner: user, _id: key }
  await db.client.withSession((session) => session.withTransaction(async () => {
    const document = await records.findOne(own, { session })
    if (!document) fail(404, 'Registro indisponível')
    checkRevision(document, expectedRevision)
    if (document.architect) fail(409, 'Pause a campanha The Architect para preservá-la. A exclusão de seu histórico não está habilitada.')
    const paths = [
      'users', 'allies', 'enemies', 'dates', 'locals',
      'habilities.atained-objects', 'habilities.money',
    ]
    const linked = await records.findOne(
      { $or: paths.map((path) => ({ ['data.' + path]: key })) }, { session },
    )
    if (linked) fail(409, 'Remova primeiro os vínculos deste registro')
    if (kind === 'campaigns')
      await db.collection('events').deleteMany({ campaign: key }, { session })
    const result = await records.deleteOne({ ...own, ...revisionFilter(expectedRevision) }, { session })
    if (result?.deletedCount === 0) revisionConflict()
  }))
}
