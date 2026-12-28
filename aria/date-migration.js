import { z } from 'zod'
import { requireAriaAdmin } from './policy.js'
import { legacyInterval, timelineMetadata } from './chronology.js'
import { readResource, saveResource } from './service.js'
import { backfillTimeline, createTimelineIndex } from './timeline.js'

const date = z.string().max(300)
const changeSchema = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/), title: z.string().max(200), revision: z.number().int().min(0),
  from: z.object({ start: date, end: date }).strict(), to: z.object({ start: date, end: date }).strict() }).strict()
const planSchema = z.object({ version: z.literal(1), owner: z.string(), changes: z.array(changeSchema).max(2000),
  unchanged: z.number().int(), review: z.array(z.object({ id: z.string(), title: z.string(), reason: z.string() }).strict()) }).strict()
export async function planDateMigration(db, user) {
  requireAriaAdmin(user)
  const plan = { version: 1, owner: user, changes: [], unchanged: 0, review: [] }
  for await (const row of db.collection('aria_entities').find({ owner: user, archived: false, 'data.kind': { $in: ['period', 'event'] } }).sort({ _id: 1 })) {
    const interval = legacyInterval(row.data)
    if (timelineMetadata(row.data).invalid) { plan.review.push({ id: row._id, title: row.data.title, reason: 'Intervalo invertido' }); continue }
    if (!interval || (row.data.fictionalDate === interval.start && (row.data.fictionalEndDate ?? '') === interval.end)) { plan.unchanged++; continue }
    plan.changes.push({ id: row._id, title: row.data.title, revision: row.revision,
      from: { start: row.data.fictionalDate ?? '', end: row.data.fictionalEndDate ?? '' }, to: interval })
  }
  return planSchema.parse(plan)
}
export async function applyDateMigration(db, user, input) {
  requireAriaAdmin(user)
  const plan = planSchema.parse(input)
  if (plan.owner !== user) throw new Error('Proprietário do plano não corresponde ao administrador.')
  const result = { updated: [], alreadyApplied: [], conflicts: [], review: plan.review }
  await createTimelineIndex(db)
  for (const item of plan.changes) {
    const row = await readResource(db, user, 'entities', item.id)
    if (row.data.fictionalDate === item.to.start && (row.data.fictionalEndDate ?? '') === item.to.end) {
      result.alreadyApplied.push(item.id); continue
    }
    const inferred = legacyInterval(row.data)
    if (!['period', 'event'].includes(row.data.kind) || row.archived || row.revision !== item.revision
      || row.data.fictionalDate !== item.from.start || (row.data.fictionalEndDate ?? '') !== item.from.end
      || inferred?.start !== item.to.start || inferred?.end !== item.to.end) { result.conflicts.push(item.id); continue }
    try {
      const saved = await saveResource(db, user, 'entities', { data: { ...row.data, fictionalDate: inferred.start, fictionalEndDate: inferred.end },
        reason: `Separar intervalo explícito para a cronologia. Data conhecida original: ${JSON.stringify(item.from.start)}.` }, row._id, item.revision)
      result.updated.push({ id: saved._id, title: saved.data.title, revision: saved.revision, start: saved.data.fictionalDate, end: saved.data.fictionalEndDate })
    } catch (error) { if (error.status === 412) result.conflicts.push(item.id); else throw error }
  }
  result.indexed = await backfillTimeline(db, user)
  return result
}
