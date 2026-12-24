import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { MongoClient } from 'mongodb'
import { actor, login, register } from '../services/auth.service.js'
import { restoreSessionExpiration } from '../database/session-expiration.migration.js'
import { digest } from '../utils/crypto.js'

assert.ok(process.env.MONGODB_URI && process.env.MONGODB_DB, 'Configure o Atlas no ambiente local.')
const prefix = 'sessioncheck_' + randomUUID().replaceAll('-', '') + '_'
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
  const row = await sessions.findOne({ _id: id })
  assert.equal(row.expires - row.created, 86400000)
  assert.equal(row.absoluteExpires, undefined)
  const originalDeadline = row.expires
  await sessions.updateOne({ _id: id }, { $set: { absoluteExpires: originalDeadline,
    expires: new Date(Date.now() + 900000), lastActivityAt: new Date() } })
  await restoreSessionExpiration(db)
  const restored = await sessions.findOne({ _id: id })
  assert.deepEqual(restored.expires, originalDeadline)
  assert.equal(restored.absoluteExpires, undefined)
  assert.equal(restored.lastActivityAt, undefined)
  await restoreSessionExpiration(db)
  assert.deepEqual(await sessions.findOne({ _id: id }), restored)
  await read(first.token)
  passed.push('login de 24 horas e restauração real idempotente sem extensão do prazo original')
  await login(db, credentials)
  await sessions.updateOne({ _id: id }, { $set: { expires: new Date(Date.now() - 1), absoluteExpires: originalDeadline } })
  await restoreSessionExpiration(db)
  await assert.rejects(read(first.token), { status: 401 })
  assert.ok((await login(db, credentials)).token)
  await assert.rejects(login(db, credentials), { code: 'SESSION_LIMIT_REACHED' })
  passed.push('sessões vencidas não revivem e o limite de duas sessões permanece')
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
