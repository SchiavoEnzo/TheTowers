import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { MongoClient } from 'mongodb'
import { ARIA_ADMIN_ID } from '../aria/policy.js'
import * as aria from '../aria/service.js'
import { planDateMigration, applyDateMigration } from '../aria/date-migration.js'
import { listTimeline } from '../aria/timeline.js'

if (!process.env.MONGODB_URI || !process.env.MONGODB_DB) throw new Error('Configure o ambiente MongoDB local.')
const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, maxPoolSize: 5 })
const prefix = 'timelinecheck_' + randomUUID().replaceAll('-', '') + '_', allowed = new Set(['aria_entities', 'aria_revisions', 'aria_audit'])
let target
try {
  await client.connect(); target = client.db(process.env.MONGODB_DB)
  const db = { client, collection(name) { assert.ok(allowed.has(name)); return target.collection(prefix + name) } }
  const save = (data) => aria.saveResource(db, ARIA_ADMIN_ID, 'entities', { data })
  const range = await save({ kind: 'period', title: 'Intervalo de teste', fictionalDate: '10 a 20' })
  await save({ kind: 'event', title: 'Marco de teste', fictionalDate: '2' })
  const unknown = await save({ kind: 'event', title: 'Sem data de teste' })
  await db.collection('aria_entities').updateOne({ _id: unknown._id }, { $unset: { timeline: '' } })
  const plan = await planDateMigration(db, ARIA_ADMIN_ID); assert.equal(plan.changes.length, 1)
  const result = await applyDateMigration(db, ARIA_ADMIN_ID, plan); assert.equal(result.updated.length, 1); assert.equal(result.indexed.conflicts, 0)
  assert.equal((await aria.readResource(db, ARIA_ADMIN_ID, 'entities', range._id)).data.fictionalEndDate, '20')
  assert.equal((await aria.readRevision(db, ARIA_ADMIN_ID, range.currentRevisionId)).data.fictionalDate, '10 a 20')
  const rows = []; let after
  do { const page = await listTimeline(db, ARIA_ADMIN_ID, { limit: 1, ...(after ? { after } : {}) }); rows.push(...page.items); after = page.nextCursor; assert.equal(page.pendingCount, 0) } while (after)
  assert.deepEqual(rows.map((r) => r.timeline.hasDate ? r.timeline.orderYear : null), [2, 10, null])
  assert.equal((await applyDateMigration(db, ARIA_ADMIN_ID, plan)).alreadyApplied.length, 1)
  await assert.rejects(listTimeline(db, 'b'.repeat(24)), { status: 404 })
  console.log(JSON.stringify({ passed: ['conversão transacional versionada', 'índice e cursor cronológico no Atlas', 'reexecução idempotente', 'isolamento do administrador'] }))
} catch (error) {
  console.error('Verificação da cronologia falhou:', error.name)
  if (error instanceof assert.AssertionError) console.error(error.message)
  process.exitCode = 1
} finally {
  if (target) {
    let removed = 0
    for (const name of allowed) { const scoped = prefix + name; assert.ok(scoped.startsWith(prefix) && prefix.length > 40); try { await target.collection(scoped).drop(); removed++ } catch (e) { if (e.code !== 26) throw e } }
    const left = await target.listCollections({ name: { $regex: '^' + prefix } }, { nameOnly: true }).toArray()
    assert.equal(left.length, 0); console.log(JSON.stringify({ temporaryCollectionsRemoved: removed, remaining: left.length }))
  }
  await client.close()
}
