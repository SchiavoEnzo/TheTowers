import test from 'node:test'
import assert from 'node:assert/strict'
import { actor, login, register } from '../services/auth.service.js'
import { authDatabase } from '../test-support/auth-database.js'
import { restoreSessionExpiration } from '../database/session-expiration.migration.js'
import { dispatch } from '../routes/index.js'

const day = 86400000, credentials = { email: 'session@example.invalid', password: 'Senha-de-teste-12345' }
const read = (db, token) => actor(db, { headers: { authorization: 'Bearer ' + token } })
async function fixture() {
  const { db, state } = authDatabase(); await register(db, credentials)
  const result = await login(db, credentials)
  return { db, state, result }
}
test('login dura 24 horas sem limite de inatividade nem necessidade de heartbeat', async () => {
  const { db, state, result } = await fixture(), row = state.sessions[0]
  assert.equal(row.expires - row.created, day)
  assert.equal(row.absoluteExpires, undefined)
  assert.equal(result.idleExpires, undefined)
  row.created = new Date(Date.now() - 3600000); row.expires = new Date(row.created.getTime() + day)
  const before = structuredClone(row)
  await read(db, result.token); await read(db, result.token)
  assert.deepEqual(row, before)
})
test('compatibilidade de clientes antigos não recria a regra nem renova o limite de 24 horas', async () => {
  const { db, state, result } = await fixture(), before = structuredClone(state.sessions)
  const session = await read(db, result.token), res = { json(value) { this.body = value } }
  await dispatch(db, ['auth', 'activity'], { method: 'POST', headers: {}, query: {} }, res, session)
  assert.equal(res.body.inactivityTimeoutEnabled, false)
  assert.deepEqual(state.sessions, before)
  assert.deepEqual(res.body.expires, result.expires)
})
test('restauração preserva o vencimento original e não revive sessões expiradas ou revogadas', async () => {
  const now = Date.now(), deadline = new Date(now + day), rows = [
    { _id: 'live', expires: new Date(now + 900000), absoluteExpires: deadline, lastActivityAt: new Date(now) },
    { _id: 'expired', expires: new Date(now - 1), absoluteExpires: deadline },
    { _id: 'absolute-expired', expires: deadline, absoluteExpires: new Date(now - 1) },
    { _id: 'normal', expires: deadline },
  ]
  const { db, state } = authDatabase({ sessions: rows }), previous = structuredClone(rows)
  await restoreSessionExpiration(db)
  assert.deepEqual(rows[0], { _id: 'live', expires: deadline })
  assert.deepEqual(rows.slice(1), previous.slice(1)); assert.equal(rows.length, 4)
  const restored = structuredClone(state.sessions)
  await restoreSessionExpiration(db); assert.deepEqual(state.sessions, restored)
})
test('expiração de 24 horas continua válida e libera uma das duas vagas sem depender do TTL', async () => {
  const { db, state, result } = await fixture(); await login(db, credentials)
  await assert.rejects(login(db, credentials), { code: 'SESSION_LIMIT_REACHED' })
  state.sessions[0].expires = new Date(Date.now() - 1)
  await assert.rejects(read(db, result.token), { status: 401 })
  await restoreSessionExpiration(db)
  await assert.rejects(read(db, result.token), { status: 401 })
  assert.ok((await login(db, credentials)).token)
})
