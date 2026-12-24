import test from 'node:test'
import assert from 'node:assert/strict'
import { actor, login, register, renewSession } from '../services/auth.service.js'
import { authDatabase } from '../test-support/auth-database.js'
import { idleTimeoutMs, sessionLifetimeMs } from '../models/session.js'
import { migrateSessionExpiration } from '../database/session-expiration.migration.js'
import { dispatch } from '../routes/index.js'

const credentials = { email: 'idle@example.invalid', password: 'Senha-de-teste-12345' }
const read = (db, token) => actor(db, { headers: { authorization: 'Bearer ' + token } })
async function fixture() {
  const { db, state } = authDatabase(); await register(db, credentials)
  const result = await login(db, credentials)
  return { db, state, result }
}
test('login concede exatamente 15 minutos de inatividade e um teto absoluto de 24 horas', async () => {
  const { state, result } = await fixture(), row = state.sessions[0]
  assert.equal(idleTimeoutMs, 900000)
  assert.equal(row.expires - row.created, idleTimeoutMs)
  assert.equal(row.absoluteExpires - row.created, sessionLifetimeMs)
  assert.deepEqual(result.idleExpires, row.expires)
  assert.deepEqual(result.expires, row.absoluteExpires)
})
test('consultas repetidas não renovam a janela; sinal de atividade autenticado renova', async () => {
  const { db, state, result } = await fixture(), row = state.sessions[0]
  row.expires = new Date(Date.now() + 1000)
  const previous = new Date(row.expires)
  await read(db, result.token); await read(db, result.token)
  assert.deepEqual(row.expires, previous)
  const start = Date.now()
  const session = await read(db, result.token)
  const res = { json(value) { this.body = value } }
  await dispatch(db, ['auth', 'activity'], { method: 'POST', headers: {}, query: {} }, res, session)
  assert.ok(row.expires.getTime() >= start + idleTimeoutMs)
  assert.deepEqual(res.body.idleExpires, row.expires)
})
test('atividade concorrente não reduz a validade e nunca ultrapassa 24 horas', async () => {
  const { db, state, result } = await fixture(), row = state.sessions[0]
  row.expires = new Date(Date.now() + idleTimeoutMs + 1000)
  const previous = new Date(row.expires)
  await Promise.all([renewSession(db, row), renewSession(db, row)])
  assert.deepEqual(row.expires, previous)
  row.absoluteExpires = new Date(Date.now() + 5000); row.expires = new Date(row.absoluteExpires)
  assert.deepEqual((await renewSession(db, row)).idleExpires, row.absoluteExpires)
  row.absoluteExpires = new Date(Date.now() - 1)
  await assert.rejects(read(db, result.token), { status: 401 })
  await assert.rejects(renewSession(db, row), { status: 401 })
})
test('sessão vencida não revive e libera uma das duas vagas antes do TTL', async () => {
  const { db, state, result } = await fixture(); await login(db, credentials)
  const row = state.sessions[0]; row.expires = new Date(Date.now() - 1)
  await assert.rejects(read(db, result.token), { status: 401 })
  await assert.rejects(renewSession(db, row), { status: 401 })
  assert.ok((await login(db, credentials)).token)
  await assert.rejects(login(db, credentials), { code: 'SESSION_LIMIT_REACHED' })
})
test('migração legada é idempotente, não revive sessões e respeita o vencimento original', async () => {
  const now = Date.now(), rows = [
    { _id: 'long', expires: new Date(now + sessionLifetimeMs) },
    { _id: 'short', expires: new Date(now + 5000) },
    { _id: 'expired', expires: new Date(now - 1) },
  ]
  const { db, state } = authDatabase({ sessions: rows })
  await migrateSessionExpiration(db)
  assert.ok(rows[0].expires.getTime() <= Date.now() + idleTimeoutMs)
  assert.equal(rows[0].absoluteExpires.getTime(), now + sessionLifetimeMs)
  assert.equal(rows[1].expires.getTime(), now + 5000)
  assert.equal(rows[2].absoluteExpires, undefined)
  const previous = structuredClone(state.sessions)
  await migrateSessionExpiration(db)
  assert.deepEqual(state.sessions, previous)
})
