import assert from 'node:assert/strict'
import { actor, login, logout, register } from '../../services/auth.service.js'
import { token, digest } from '../../utils/crypto.js'
import { migrateSessionLimit } from '../../database/auth-limits.migration.js'
import { migrateSessionExpiration } from '../../database/session-expiration.migration.js'
import { idleTimeoutMs, sessionLifetimeMs } from '../../models/session.js'

// Receives the prefixed database from verify-mongodb.js, never a production DB.
export async function verifyAuthLimits(db, credentials, originalToken) {
  const accounts = db.collection('accounts'), sessions = db.collection('sessions')
  const account = await accounts.findOne({ email: credentials.email })
  const user = account._id.toString()
  const read = (raw) => actor(db, { headers: { authorization: `Bearer ${raw}` } })
  const originalId = digest(originalToken)
  const initial = await sessions.findOne({ _id: originalId })
  assert.equal(initial.absoluteExpires - initial.created, sessionLifetimeMs)
  assert.ok(initial.expires - initial.created >= idleTimeoutMs)
  await sessions.updateOne({ _id: originalId }, { $set: { expires: new Date(Date.now() + 2 * 60000) } })
  const renewal = Date.now()
  const refreshed = await read(originalToken)
  assert.ok(refreshed.expires.getTime() >= renewal + idleTimeoutMs)
  assert.ok(refreshed.expires.getTime() <= Date.now() + idleTimeoutMs)
  assert.deepEqual(refreshed.absoluteExpires, initial.absoluteExpires)

  assert.equal(await accounts.countDocuments(), 1)
  for (let index = 0; index < 10; index++)
    await register(db, { ...credentials, email: `fixture-${index}-${credentials.email}` })
  assert.equal(await accounts.countDocuments(), 11)
  await assert.rejects(register(db, credentials), { code: 11000 })
  const attempts = await Promise.allSettled([0, 1].map((index) =>
    register(db, { ...credentials, email: `last-${index}-${credentials.email}` })))
  assert.equal(attempts.filter(({ status }) => status === 'fulfilled').length, 1)
  const rejected = attempts.find(({ status }) => status === 'rejected')
  assert.equal(rejected.reason.code, 'ACCOUNT_LIMIT_REACHED')
  assert.equal(await accounts.countDocuments(), 12)
  await assert.rejects(register(db, { ...credentials, email: `overflow-${credentials.email}` }), { status: 403 })

  const logins = await Promise.allSettled([login(db, credentials), login(db, credentials)])
  assert.equal(logins.filter(({ status }) => status === 'fulfilled').length, 1)
  assert.equal(logins.find(({ status }) => status === 'rejected').reason.code, 'SESSION_LIMIT_REACHED')
  let extra = logins.find(({ status }) => status === 'fulfilled').value
  assert.equal(await sessions.countDocuments({ user, expires: { $gt: new Date() } }), 2)
  assert.ok(await read(originalToken))

  // Keep an expired document physically present, so login cannot rely on TTL.
  const expiredId = digest(extra.token)
  const hardDeadline = new Date(Date.now() + 2 * 60000)
  await sessions.updateOne({ _id: expiredId }, { $set: { expires: hardDeadline, absoluteExpires: hardDeadline } })
  assert.deepEqual((await read(extra.token)).expires, hardDeadline)
  await sessions.updateOne({ _id: expiredId }, { $set: { expires: new Date(Date.now() - 1000) } })
  extra = await login(db, credentials)
  await assert.rejects(read(logins.find(({ status }) => status === 'fulfilled').value.token), { status: 401 })
  assert.equal(await sessions.countDocuments({ user, expires: { $gt: new Date() } }), 2)
  await logout(db, await read(extra.token))
  extra = await login(db, credentials)
  assert.ok(await read(originalToken))
  await logout(db, await read(extra.token))
  await sessions.deleteOne({ _id: expiredId })

  // Legacy excess is reduced once, keeping the two furthest expiry dates.
  const legacy = [token(), token()]
  await sessions.insertMany(legacy.map((raw, index) => ({ _id: digest(raw), user,
    expires: new Date(Date.now() + (index + 1) * 60000) })))
  await migrateSessionLimit(db)
  assert.equal(await sessions.countDocuments({ user, expires: { $gt: new Date() } }), 2)
  await assert.rejects(read(legacy[0]), { status: 401 })
  assert.ok(await read(originalToken))
  await migrateSessionLimit(db)
  assert.ok(await read(legacy[1]))
  await logout(db, await read(legacy[1]))

  const legacyId = digest(token()), legacyExpiry = new Date(Date.now() + 3600000)
  await sessions.insertOne({ _id: legacyId, user, expires: legacyExpiry })
  const migrationStart = Date.now()
  await migrateSessionExpiration(db)
  const migrated = await sessions.findOne({ _id: legacyId })
  assert.ok(migrated.expires.getTime() >= migrationStart + idleTimeoutMs)
  assert.ok(migrated.expires.getTime() <= Date.now() + idleTimeoutMs)
  assert.deepEqual(migrated.absoluteExpires, legacyExpiry)
  await migrateSessionExpiration(db)
  assert.deepEqual(await sessions.findOne({ _id: legacyId }), migrated)
  await sessions.deleteOne({ _id: legacyId })
  assert.equal(await sessions.countDocuments(), 1)
  return [
    '12ª conta aceita e apenas um cadastro simultâneo ocupou a última vaga',
    'terceiro login recusado sem revogar sessões anteriores, inclusive sob concorrência',
    'expiração e logout liberam vagas sem depender da execução do TTL',
    'migração de excesso legado de sessões é repetível e preserva as duas mais recentes',
    'atividade renova a sessão por dez minutos e respeita o vencimento original',
    'sessões antigas recebem a janela de inatividade uma única vez',
  ]
}
