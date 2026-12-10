import { fail } from '../utils/errors.js'
import { member } from '../utils/records.js'

export const transaction = (db, task) => db.client.withSession((session) => session.withTransaction(() => task(session)))
export async function loadCampaign(db, user, campaign, session, admin = false) {
  const record = await db.collection('records').findOne({ _id: campaign, kind: 'campaigns', ...member(user) }, { session })
  if (!record?.architect) fail(404, 'Campanha The Architect indisponível.')
  if (admin && record.owner !== user) fail(403, 'Somente o administrador da campanha pode fazer isso.')
  return record
}
export async function lockState(db, campaign, version, session) {
  const result = await db.collection('architect_sessions').updateOne({ _id: campaign, version },
    { $inc: { version: 1 } }, { session })
  if (result.matchedCount !== 1) fail(409, 'A campanha mudou. Atualize a tela antes de tentar novamente.')
}
export async function initializeGate(collection, key, fields) {
  try { await collection.updateOne({ _id: key }, { $setOnInsert: fields }, { upsert: true }) }
  catch (error) { if (error.code !== 11000) throw error }
}
export async function rateLimit(db, key, limit, periodMs = 3600000, now = new Date()) {
  const bucket = Math.floor(now.getTime() / periodMs), _id = `${key}:${bucket}`
  const counters = db.collection('architect_limits')
  await initializeGate(counters, _id, { count: 0, expires: new Date((bucket + 2) * periodMs) })
  const result = await counters.updateOne({ _id, count: { $lt: limit } }, { $inc: { count: 1 } })
  if (!result.matchedCount) fail(429, 'Limite de frequência atingido. Aguarde para tentar novamente.')
}
