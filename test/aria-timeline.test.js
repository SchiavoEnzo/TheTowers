import test from 'node:test'
import assert from 'node:assert/strict'
import { legacyInterval, parseYear, timelineMetadata } from '../aria/chronology.js'
import { listTimeline, backfillTimeline } from '../aria/timeline.js'
import { planDateMigration, applyDateMigration } from '../aria/date-migration.js'
import { architectDatabase } from '../test-support/architect-database.js'
import { ARIA_ADMIN_ID as owner } from '../aria/policy.js'
import * as aria from '../aria/service.js'

const save = (db, data, row) => aria.saveResource(db, owner, 'entities', { data }, row?._id, row?.revision)
test('anos fictícios e intervalos abertos são interpretados sem converter hoje em uma data terrestre', () => {
  assert.deepEqual(legacyInterval({ fictionalDate: '100 a 300' }), { start: '100', end: '300' })
  assert.deepEqual(legacyInterval({ fictionalDate: '99 e antes' }), { start: '', end: '99' })
  assert.deepEqual(legacyInterval({ fictionalDate: '400 para frente' }), { start: '400', end: '' })
  const present = timelineMetadata({ kind: 'period', fictionalDate: '301 a hoje' })
  assert.equal(present.startYear, 301); assert.equal(present.endYear, null); assert.equal(present.endPresent, true)
  assert.equal(timelineMetadata({ fictionalDate: 'Desconhecida' }).hasDate, false)
  assert.equal(parseYear('cerca de -20').year, -20)
  assert.equal(timelineMetadata({ fictionalDate: '12/03/400' }).hasDate, false)
  assert.equal(legacyInterval({ fictionalDate: '100 a 300', fictionalEndDate: '500' }), null)
})
test('cronologia ordena numericamente, pagina anos iguais e mantém datas indefinidas no fim', async () => {
  const { db, state } = architectDatabase()
  await save(db, { kind: 'event', title: 'Ano dez', fictionalDate: '10' })
  await save(db, { kind: 'period', title: 'Ano dois', fictionalDate: '2', fictionalEndDate: '20' })
  await save(db, { kind: 'event', title: 'Outro ano dois', fictionalDate: '2' })
  await save(db, { kind: 'event', title: 'Sem data', fictionalCreationDate: '1' })
  await save(db, { kind: 'character', title: 'Fora da cronologia', fictionalDate: '1' })
  state.aria_entities.push({ ...structuredClone(state.aria_entities[0]), _id: 'f'.repeat(24), owner: 'b'.repeat(24) })
  let after, all = []
  do { const page = await listTimeline(db, owner, { limit: 1, ...(after ? { after } : {}) }); all.push(...page.items); after = page.nextCursor; assert.equal(page.total, 4) } while (after)
  assert.deepEqual(all.map((r) => r.timeline.hasDate ? r.timeline.orderYear : null), [2, 2, 10, null])
  assert.equal(new Set(all.map((r) => r._id)).size, 4)
  assert.equal((await listTimeline(db, owner, { kinds: 'period' })).total, 1)
  assert.equal((await listTimeline(db, owner, { kinds: '' })).total, 0)
  await assert.rejects(listTimeline(db, 'b'.repeat(24)), { status: 404 })
  await assert.rejects(listTimeline(db, owner, { after: 'invalido' }), { name: 'ZodError' })
})
test('fim opcional e publicação versionada preservam datas e recusam intervalo invertido', async () => {
  const { db } = architectDatabase()
  let row = await save(db, { kind: 'period', title: 'Era', fictionalDate: '10', fictionalEndDate: '20' })
  await assert.rejects(save(db, { ...row.data, fictionalEndDate: '5' }, row), { name: 'ZodError' })
  const review = await aria.publicationReview(db, owner, 'entities', row._id)
  row = await aria.publication(db, owner, 'entities', row._id, row.revision, 'Aprovar datas', false, review.signature)
  await save(db, { ...row.data, fictionalEndDate: '30' }, row)
  const published = await aria.readResource(db, owner, 'entities', row._id, 'published')
  assert.equal(published.data.fictionalEndDate, '20'); assert.equal(published.timeline.endYear, 20)
})
test('conversão explícita é auditada, idempotente e protege edições concorrentes', async () => {
  const { db, state } = architectDatabase()
  const a = await save(db, { kind: 'period', title: 'Intervalo', fictionalDate: '100 a 300' })
  const b = await save(db, { kind: 'period', title: 'Antes', fictionalDate: '99 e antes' })
  const c = await save(db, { kind: 'event', title: 'Editado em paralelo', fictionalDate: '400 a 500' })
  delete state.aria_entities.find((r) => r._id === b._id).timeline
  const before = structuredClone(state)
  const plan = await planDateMigration(db, owner); assert.equal(plan.changes.length, 3); assert.deepEqual(state, before)
  await save(db, { ...c.data, summary: 'Edição concorrente' }, c)
  const result = await applyDateMigration(db, owner, plan)
  assert.equal(result.updated.length, 2); assert.deepEqual(result.conflicts, [c._id])
  assert.equal((await aria.readResource(db, owner, 'entities', a._id)).data.fictionalEndDate, '300')
  assert.equal((await aria.readResource(db, owner, 'entities', b._id)).data.fictionalDate, '')
  assert.equal((await aria.readRevision(db, owner, a.currentRevisionId)).data.fictionalDate, '100 a 300')
  assert.equal((await applyDateMigration(db, owner, plan)).alreadyApplied.length, 2)
  assert.equal((await backfillTimeline(db, owner)).updated, 0)
})
