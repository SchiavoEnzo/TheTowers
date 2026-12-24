import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { MongoClient } from 'mongodb'
import { actor, login, register, renewSession } from '../services/auth.service.js'
import { migrateSessionExpiration } from '../database/session-expiration.migration.js'
import { idleTimeoutMs, sessionLifetimeMs } from '../models/session.js'
import { digest } from '../utils/crypto.js'

assert.ok(process.env.MONGODB_URI && process.env.MONGODB_DB, 'Configure o Atlas no ambiente local.')
const prefix = 'idlecheck_' + randomUUID().replaceAll('-', '') + '_'
const allowed = new Set(['accounts', 'sessions', 'quotas'])
const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, maxPoolSize: 5 })
const passed = []; let target
try {
  await client.connect(); target = client.db(process.env.MONGODB_DB)
  const db = { client, collection(name) { assert.ok(allowed.has(name)); return target.collection(prefix + name) } }
  const credentials = { email: 'isolated@example.invalid', password: randomUUID() }
  await register(db, credentials)
  const first = await login(db, credentials), read = (raw) => actor(db, { headers: { authorization: 'Bearer ' + raw } })
  const sessions = db.collection('sessions'), id = digest(first.token)
  let row = await sessions.findOne({ _id: id })
  assert.equal(row.expires - row.created, idleTimeoutMs)
  assert.equal(row.absoluteExpires - row.created, sessionLifetimeMs)
  const old = new Date(Date.now() + 5000)
  await sessions.updateOne({ _id: id }, { $set: { expires: old } })
  await read(first.token); await read(first.token)
  assert.deepEqual((await sessions.findOne({ _id: id })).expires, old)
  const lowerBound = Date.now() + idleTimeoutMs
  const refreshed = await renewSession(db, await read(first.token))
  assert.ok(refreshed.idleExpires.getTime() >= lowerBound)
  const concurrent = await Promise.all([renewSession(db, row), renewSession(db, row)])
  row = await sessions.findOne({ _id: id })
  assert.ok(concurrent.every((v) => v.idleExpires <= row.expires))
  passed.push('15 minutos, polling sem renovação e atividade concorrente atômica')
  const bound = new Date(Date.now() + 5000)
  await sessions.updateOne({ _id: id }, { $set: { expires: bound, absoluteExpires: bound } })
  assert.deepEqual((await renewSession(db, row)).idleExpires, bound)
  await login(db, credentials)
  await sessions.updateOne({ _id: id }, { $set: { expires: new Date(Date.now() - 1) } })
  await assert.rejects(read(first.token), { status: 401 })
  await assert.rejects(renewSession(db, row), { status: 401 })
  assert.ok((await login(db, credentials)).token)
  await assert.rejects(login(db, credentials), { code: 'SESSION_LIMIT_REACHED' })
  passed.push('teto absoluto, sessão vencida não revive e limite de duas sessões preservado')
  const legacy = { _id: 'legacy', expires: new Date(Date.now() + sessionLifetimeMs) }
  await sessions.insertOne(legacy)
  await migrateSessionExpiration(db)
  const migrated = await sessions.findOne({ _id: legacy._id })
  assert.deepEqual(migrated.absoluteExpires, legacy.expires)
  assert.ok(migrated.expires.getTime() <= Date.now() + idleTimeoutMs)
  await migrateSessionExpiration(db)
  assert.deepEqual(await sessions.findOne({ _id: legacy._id }), migrated)
  passed.push('migração real idempotente e limitada à janela de adaptação')
  console.log(JSON.stringify({ passed }, null, 2))
} catch (error) {
  console.error('Verificação isolada falhou:', error.name)
  if (error instanceof assert.AssertionError) console.error(error.message)
  process.exitCode = 1
} finally {
  if (target) {
    let removed = 0
    for (const name of allowed) {
      const scoped = prefix + name
      assert.ok(scoped.startsWith(prefix) && prefix.length > 40)
      try { await target.collection(scoped).drop(); removed++ } catch (error) { if (error.code !== 26) throw error }
    }
    const remaining = await target.listCollections({ name: { $regex: '^' + prefix } }, { nameOnly: true }).toArray()
    assert.equal(remaining.length, 0)
    console.log(JSON.stringify({ temporaryCollectionsRemoved: removed, remaining: remaining.length }))
  }
  await client.close()
}
