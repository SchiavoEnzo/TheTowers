import test from 'node:test'
import assert from 'node:assert/strict'
import { ObjectId } from 'mongodb'
import { actor, login, logout, register } from '../services/auth.service.js'
import { digest } from '../utils/crypto.js'
import { authDatabase } from '../test-support/auth-database.js'
import { migrateSessionLimit } from '../database/auth-limits.migration.js'

const credentials = { email: 'limite@example.invalid', password: 'Senha-de-teste-12345' }
const existing = (count) => Array.from({ length: count }, (_, index) => ({ _id: new ObjectId(), email: `existing-${index}@example.invalid` }))

test('a 12ª conta é criada e a 13ª é recusada sem excluir contas existentes', async () => {
  const { db, state } = authDatabase({ accounts: existing(11) })
  const before = state.accounts.map(({ _id }) => _id.toString())
  await register(db, credentials)
  await assert.rejects(register(db, { ...credentials, email: 'excedente@example.invalid' }),
    { status: 403, code: 'ACCOUNT_LIMIT_REACHED' })
  assert.equal(state.accounts.length, 12)
  assert.deepEqual(state.accounts.slice(0, 11).map(({ _id }) => _id.toString()), before)
})

test('email repetido reverte a reserva e não consome a última vaga', async () => {
  const { db, state } = authDatabase({ accounts: existing(10) })
  await register(db, credentials)
  await assert.rejects(register(db, credentials), { code: 11000 })
  assert.equal(state.accounts.length, 11)
  assert.equal(state.quotas[0].revision, 1)
  await register(db, { ...credentials, email: 'ultima-vaga@example.invalid' })
  assert.equal(state.accounts.length, 12)
})

test('duas sessões são preservadas, a terceira é recusada e logout libera uma vaga', async () => {
  const { db, state } = authDatabase()
  await register(db, credentials)
  const first = await login(db, credentials), second = await login(db, credentials)
  await assert.rejects(login(db, credentials), { status: 409, code: 'SESSION_LIMIT_REACHED' })
  const read = (token) => actor(db, { headers: { authorization: `Bearer ${token}` } })
  assert.ok(await read(first.token))
  assert.ok(await read(second.token))
  assert.equal(state.sessions.length, 2)
  await logout(db, await read(first.token))
  await assert.rejects(read(first.token), { status: 401 })
  assert.ok((await login(db, credentials)).token)
  assert.equal(state.sessions.length, 2)
})

test('sessão expirada libera vaga mesmo antes da remoção pelo TTL; senha errada não altera sessões', async () => {
  const { db, state } = authDatabase()
  await register(db, credentials)
  const expired = await login(db, credentials)
  state.sessions.find(({ _id }) => _id === digest(expired.token)).expires = new Date(Date.now() - 1000)
  await login(db, credentials)
  await login(db, credentials)
  const sessionIds = state.sessions.map(({ _id }) => _id)
  await assert.rejects(login(db, { ...credentials, password: 'senha-incorreta-123' }), { status: 401 })
  assert.deepEqual(state.sessions.map(({ _id }) => _id), sessionIds)
  assert.equal(state.sessions.filter(({ expires }) => expires > new Date()).length, 2)
})

test('migração mantém as duas sessões antigas com maior vencimento e é repetível', async () => {
  const { db, state } = authDatabase()
  await register(db, credentials)
  const user = state.accounts[0]._id.toString()
  state.sessions = [1, 2, 3].map((n) => ({ _id: String(n).padStart(64, '0'), user, expires: new Date(Date.now() + n * 60000) }))
  await migrateSessionLimit(db)
  assert.deepEqual(state.sessions.map(({ _id }) => _id), ['2'.padStart(64, '0'), '3'.padStart(64, '0')])
  const revision = state.accounts[0].sessionRevision
  await migrateSessionLimit(db)
  assert.equal(state.accounts[0].sessionRevision, revision)
  assert.equal(state.accounts.length, 1)
})
