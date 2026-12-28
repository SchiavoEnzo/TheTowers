import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'
import { requireAriaAdmin } from './policy.js'
import { timelineMetadata } from './chronology.js'

const id = z.string().regex(/^[a-f0-9]{24}$/)
const cursorSchema = z.object({ hasDate: z.boolean(), orderYear: z.number().int().min(-999999999999).max(999999999999), id }).strict()
export async function createTimelineIndex(db) {
  await db.collection('aria_entities').createIndex({ owner: 1, archived: 1, 'data.kind': 1,
    'timeline.hasDate': -1, 'timeline.orderYear': 1, _id: 1 }, { name: 'aria_timeline_order_v1' })
}
export async function backfillTimeline(db, user) {
  requireAriaAdmin(user)
  let updated = 0, conflicts = 0
  for await (const row of db.collection('aria_entities').find({ owner: user, 'data.kind': { $in: ['period', 'event'] } })) {
    const timeline = timelineMetadata(row.data)
    if (isDeepStrictEqual(row.timeline, timeline)) continue
    const result = await db.collection('aria_entities').updateOne({ _id: row._id, owner: user, revision: row.revision }, { $set: { timeline } })
    if (result.matchedCount) updated++; else conflicts++
  }
  return { updated, conflicts }
}
export async function listTimeline(db, user, query = {}) {
  requireAriaAdmin(user)
  const kinds = query.kinds === undefined ? ['period', 'event'] : z.string().max(40)
    .transform((v) => v === '' ? [] : v.split(',')).pipe(z.array(z.enum(['period', 'event'])).max(2)).parse(query.kinds)
  const filter = { owner: user, archived: false, 'data.kind': { $in: [...new Set(kinds)] } }
  if (query.worldId) filter['data.worldId'] = query.worldId === 'none' ? null : id.parse(query.worldId)
  const pendingCount = await db.collection('aria_entities').countDocuments({ ...filter, 'timeline.version': { $ne: 1 } })
  const indexed = { ...filter, 'timeline.version': 1 }
  const limit = z.coerce.number().int().min(1).max(100).parse(query.limit ?? 100)
  let after
  if (query.after !== undefined) {
    const raw = z.string().max(512).regex(/^[A-Za-z0-9_-]+$/).parse(query.after)
    let decoded
    try { decoded = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) } catch { decoded = null }
    const cursor = cursorSchema.parse(decoded)
    after = cursor.hasDate ? { $or: [
      { 'timeline.hasDate': true, 'timeline.orderYear': { $gt: cursor.orderYear } },
      { 'timeline.hasDate': true, 'timeline.orderYear': cursor.orderYear, _id: { $gt: cursor.id } },
      { 'timeline.hasDate': false },
    ] } : { 'timeline.hasDate': false, _id: { $gt: cursor.id } }
  }
  const [rows, total, undatedCount] = await Promise.all([
    db.collection('aria_entities').find({ ...indexed, ...after }).sort({ 'timeline.hasDate': -1, 'timeline.orderYear': 1, _id: 1 }).limit(limit + 1).toArray(),
    db.collection('aria_entities').countDocuments(indexed),
    db.collection('aria_entities').countDocuments({ ...indexed, 'timeline.hasDate': false }),
  ])
  const items = rows.slice(0, limit).map((row) => ({ _id: row._id, revision: row.revision, timeline: row.timeline,
    data: { kind: row.data.kind, title: row.data.title, summary: row.data.summary, worldId: row.data.worldId,
      parentId: row.data.parentId, fictionalDate: row.data.fictionalDate, fictionalEndDate: row.data.fictionalEndDate ?? '' } }))
  const last = items.at(-1)
  const nextCursor = rows.length > limit ? Buffer.from(JSON.stringify({ hasDate: last.timeline.hasDate,
    orderYear: last.timeline.orderYear, id: last._id })).toString('base64url') : null
  return { items, total, undatedCount, pendingCount, nextCursor, hasMore: !!nextCursor }
}
