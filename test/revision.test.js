import test from 'node:test'
import assert from 'node:assert/strict'
import { dispatch } from '../routes/index.js'
import { handleApiError } from '../utils/errors.js'
import { requestRevision } from '../utils/revision.js'

const id = 'a'.repeat(24), user = 'b'.repeat(24)
const data = { name: 'Créditos', desc: 'Original' }
function fixture() {
  let stored = { _id: id, kind: 'money', owner: user, data: structuredClone(data) }
  let race = false, writes = 0
  const matches = (filter) => stored && Object.entries(filter).every(([key, value]) =>
    key === '$or' ? value.some(matches) : value && typeof value === 'object' && '$exists' in value
      ? Object.hasOwn(stored, key) === value.$exists : stored[key] === value)
  const records = {
    async findOne(filter) { if (filter.$or && !('_id' in filter)) return null; return matches(filter) ? structuredClone(stored) : null },
    async updateOne(filter, { $set }) {
      if (race) { race = false; stored.revision = (stored.revision ?? 0) + 1; stored.data.desc = 'Alteração concorrente'; }
      if (!matches(filter)) return { matchedCount: 0 }
      writes++; Object.assign(stored, structuredClone($set)); return { matchedCount: 1 }
    },
    async deleteOne(filter) { if (!matches(filter)) return { deletedCount: 0 }; stored = null; return { deletedCount: 1 } },
  }
  const db = { collection: () => records, client: { withSession: (callback) => callback({ withTransaction: (callback) => callback() }) } }
  async function request(method, body, version) {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v },
      status(code) { this.statusCode = code; return this }, json(body) { this.body = body }, end() {} }
    try { await dispatch(db, ['money', id], { method, body, query: {},
      headers: version === undefined ? {} : { 'if-match': `"${version}"` } }, res, { user }) }
    catch (error) { handleApiError(error, res) }
    return res
  }
  return { request, current: () => stored, writes: () => writes, race: () => { race = true } }
}

test('If-Match exige uma versão explícita e rejeita curingas, versões fracas e valores inválidos', () => {
  assert.throws(() => requestRevision({ headers: {} }), { status: 428 })
  assert.equal(requestRevision({ headers: { 'if-match': '"0"' } }), 0)
  for (const value of ['*', 'W/"0"', '0', '"-1"', '"01"', '"1.5"', '"9007199254740991"', ['"0"']])
    assert.throws(() => requestRevision({ headers: { 'if-match': value } }), { status: 422 })
})

test('registro legado começa em zero; gravação antiga não apaga a alteração e não realiza escrita', async () => {
  const f = fixture()
  const opened = await f.request('GET')
  assert.equal(opened.body.revision, 0)
  assert.equal(opened.headers.ETag, '"0"')
  const missing = await f.request('PUT', data)
  assert.equal(missing.statusCode, 428)
  assert.equal(missing.body.code, 'REVISION_REQUIRED')
  const first = await f.request('PUT', { ...data, name: 'Nome da primeira aba' }, 0)
  assert.equal(first.statusCode, 200)
  assert.equal(first.body.revision, 1)
  const stale = await f.request('PUT', { ...data, desc: 'Descrição da segunda aba' }, 0)
  assert.equal(stale.statusCode, 412)
  assert.equal(stale.body.code, 'REVISION_CONFLICT')
  assert.equal(f.current().data.name, 'Nome da primeira aba')
  assert.equal(f.current().data.desc, 'Original')
  assert.equal(f.writes(), 1)
  assert.equal((await f.request('PUT', { name: 'Nome da primeira aba', desc: 'Descrição reconciliada' }, 1)).statusCode, 200)
  assert.equal(f.current().revision, 2)
})

test('a condição é aplicada também na escrita, além da comparação inicial', async () => {
  const f = fixture()
  f.race()
  assert.equal((await f.request('PUT', data, 0)).statusCode, 412)
  assert.equal(f.current().data.desc, 'Alteração concorrente')
  assert.equal(f.writes(), 0)
})

test('excluir uma versão antiga falha sem remover o registro atualizado', async () => {
  const f = fixture()
  await f.request('PUT', data, 0)
  assert.equal((await f.request('DELETE', undefined, 0)).statusCode, 412)
  assert.ok(f.current())
  assert.equal((await f.request('DELETE', undefined, 1)).statusCode, 204)
  assert.equal(f.current(), null)
})
