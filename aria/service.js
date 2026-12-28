import { z } from 'zod'
import { timelineMetadata } from './chronology.js'
import { createTimelineIndex } from './timeline.js'
import { newId } from '../utils/records.js'
import { digest } from '../utils/crypto.js'
import { fail } from '../utils/errors.js'
import { requireRevision, checkRevision, revisionConflict } from '../utils/revision.js'
import { getRecord } from '../services/record.service.js'
import { requireAriaAdmin } from './policy.js'
import { parseResource, entityKinds, categories, editSchema } from './schemas.js'

const types = new Set(['entities', 'chapters', 'facts', 'relations', 'media'])
const collection = (db, type) => { if (!types.has(type)) fail(404, 'Recurso indisponível'); return db.collection(`aria_${type}`) }
const tx = (db, task) => db.client.withSession((session) => session.withTransaction(() => task(session)))
const own = (user, key) => ({ owner: user, ...(key ? { _id: key } : {}) })
export async function requireResource(db, user, type, key, session) {
  requireAriaAdmin(user)
  const row = await collection(db, type).findOne(own(user, key), { session })
  if (!row) fail(404, 'Recurso indisponível')
  return row
}
async function checkReferences(db, user, type, data, key, session) {
  const refs = []
  const add = (kind, ids) => { for (const id of ids.filter(Boolean)) refs.push([kind, id]) }
  if (type === 'entities') {
    add('entities', [data.parentId, data.worldId, data.institutionId]); add('media', [data.coverId])
    if (data.recordRef) await getRecord(db, user, data.recordRef.kind, data.recordRef.id)
    let parent = data.parentId, visited = new Set(key ? [key] : [])
    while (parent) {
      if (visited.has(parent) || visited.size > 100) fail(422, 'A hierarquia não pode conter ciclos.')
      visited.add(parent); parent = (await requireResource(db, user, 'entities', parent, session)).data.parentId
    }
    if (data.worldId && (await requireResource(db, user, 'entities', data.worldId, session)).data.kind !== 'world')
      fail(422, 'Selecione uma entidade do tipo mundo.')
  }
  if (type === 'chapters') {
    add('entities', [data.entityId])
    for (const block of data.blocks) {
      add('media', [block.assetId, ...(block.assetIds ?? [])]); add('entities', [block.entityId, ...(block.entityIds ?? [])])
      if (block.type === 'paragraph') add('entities', block.content.map(({ entityId }) => entityId))
    }
  }
  if (type === 'facts') add('entities', [data.entityId, ...data.sourceIds])
  if (type === 'relations') {
    if (data.from === data.to) fail(422, 'Uma relação precisa de duas entidades distintas.')
    add('entities', [data.from, data.to, ...data.sourceIds])
  }
  if (type === 'media') add('entities', data.entityIds)
  for (const [kind, id] of refs) {
    const row = await requireResource(db, user, kind, id, session)
    if (row.archived) fail(422, 'Uma referência aponta para conteúdo arquivado.')
    await collection(db, kind).updateOne(own(user, id), { $inc: { referenceLocks: 1 } }, { session })
  }
}
async function write(db, user, type, data, previous, reason, session, extra = {}) {
  const _id = previous?._id ?? extra._id ?? newId(), revision = (previous?.revision ?? -1) + 1, revisionId = newId(), now = new Date()
  const row = { ...previous, _id, owner: user, data, revision, currentRevisionId: revisionId,
    archived: previous?.archived ?? false, published: previous?.published ?? null,
    createdAt: previous?.createdAt ?? now, updatedAt: now, ...extra, ...(type === 'entities' ? { timeline: timelineMetadata(data) } : {}) }
  await db.collection('aria_revisions').insertOne({ _id: revisionId, owner: user, resourceType: type, resourceId: _id,
    number: revision, data, ...(row.file ? { file: row.file } : {}), archived: row.archived, published: row.published, reason, createdAt: now }, { session })
  if (previous) {
    const result = await collection(db, type).updateOne({ ...own(user, _id), revision: previous.revision }, { $set: row }, { session })
    if (!result.matchedCount) revisionConflict()
  } else await collection(db, type).insertOne(row, { session })
  await db.collection('aria_audit').insertOne({ _id: newId(), user, resourceType: type, resourceId: _id,
    revision, reason, createdAt: now }, { session })
  return row
}
export async function saveResource(db, user, type, input, key, expectedRevision) {
  requireAriaAdmin(user); if (key) requireRevision(expectedRevision)
  const body = editSchema.parse(input), data = parseResource(type, body.data)
  return tx(db, async (session) => {
    const previous = key ? await requireResource(db, user, type, key, session) : null
    if (previous) checkRevision(previous, expectedRevision)
    if (type === 'facts' && data.status !== previous?.data.status && data.status !== 'PROPOSED' && !data.justification.trim() && !body.reason.trim())
      fail(422, 'Registre uma justificativa para a classificação canônica.')
    await checkReferences(db, user, type, data, key, session)
    return write(db, user, type, data, previous, body.reason || (previous ? 'Editar rascunho' : 'Criar rascunho'), session)
  })
}
export async function listResources(db, user, type, query = {}) {
  requireAriaAdmin(user)
  const filter = own(user), limit = z.coerce.number().int().min(1).max(100).parse(query.limit ?? 50)
  if (query.before) filter._id = { $lt: z.string().regex(/^[a-f0-9]{24}$/).parse(query.before) }
  if (query.entityId) filter['data.entityId'] = z.string().regex(/^[a-f0-9]{24}$/).parse(query.entityId)
  if (query.kinds !== undefined) {
    const selected = z.string().max(500).transform((value) => value === '' ? [] : value.split(','))
      .pipe(z.array(z.enum(entityKinds)).max(entityKinds.length)).parse(query.kinds)
    filter['data.kind'] = { $in: [...new Set(selected)] }
  } else if (query.kind) filter['data.kind'] = z.enum(entityKinds).parse(query.kind)
  if (query.archived !== 'true') filter.archived = false
  if (query.q) filter[type === 'relations' ? 'data.type' : 'data.title'] = { $regex: z.string().max(100).parse(query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
  const rows = await collection(db, type).find(filter).sort({ _id: -1 }).limit(limit + 1).toArray()
  return { items: rows.slice(0, limit).map(({ _id, data, revision, archived, published, updatedAt, file }) => ({ _id,
    data: type === 'chapters' ? { title: data.title, entityId: data.entityId, order: data.order } : data,
    revision, archived, published: !!published, hasFile: !!file, updatedAt })), hasMore: rows.length > limit,
  nextCursor: rows.length > limit ? rows[limit - 1]._id : null }
}
export async function readResource(db, user, type, key, mode = 'draft') {
  const row = await requireResource(db, user, type, key)
  if (mode === 'published') {
    if (!row.published) fail(404, 'Esta unidade ainda não foi publicada.')
    const saved = await db.collection('aria_revisions').findOne({ _id: row.published.revisionId, owner: user, resourceType: type, resourceId: key })
    if (!saved) fail(503, 'Revisão publicada indisponível.')
    return { ...row, data: saved.data, file: saved.file, ...(type === 'entities' ? { timeline: timelineMetadata(saved.data) } : {}), readOnly: true }
  }
  return row
}
export async function revisions(db, user, type, key, before) {
  await requireResource(db, user, type, key)
  const filter = { owner: user, resourceType: type, resourceId: key }
  if (before !== undefined) filter.number = { $lt: z.coerce.number().int().min(0).parse(before) }
  const rows = await db.collection('aria_revisions').find(filter).sort({ number: -1 }).limit(31).toArray()
  return { items: rows.slice(0, 30), nextCursor: rows.length > 30 ? rows[29].number : null }
}
async function collectPublication(db, user, type, row, session) {
  const key = row._id
  const chapters = type === 'entities' ? await collection(db, 'chapters').find({ owner: user, 'data.entityId': key, archived: false }, { session }).sort({ _id: 1 }).limit(501).toArray() : []
  const facts = type === 'entities' ? await collection(db, 'facts').find({ owner: user, 'data.entityId': key, archived: false }, { session }).sort({ _id: 1 }).limit(501).toArray() : []
  if (chapters.length > 500 || facts.length > 500) fail(422, 'Divida a publicação em documentos menores.')
  const blocks = (type === 'chapters' ? [row] : chapters).flatMap((c) => c.data.blocks)
  const assetIds = new Set([...(type === 'entities' && row.data.coverId ? [row.data.coverId] : []),
    ...blocks.flatMap((b) => [b.assetId, ...(b.assetIds ?? [])].filter(Boolean))])
  const assets = []
  for (const assetId of [...assetIds].sort()) {
    const asset = await requireResource(db, user, 'media', assetId, session)
    if (!asset.file) fail(422, 'Uma imagem referenciada ainda não tem arquivo validado.')
    assets.push(asset)
  }
  if (session) for (const child of [...chapters, ...facts, ...assets]) {
    const kind = chapters.includes(child) ? 'chapters' : facts.includes(child) ? 'facts' : 'media'
    const locked = await collection(db, kind).updateOne({ _id: child._id, owner: user, revision: child.revision }, { $inc: { referenceLocks: 1 } }, { session })
    if (!locked.matchedCount) revisionConflict()
  }
  const signature = digest(JSON.stringify([row.currentRevisionId, ...chapters.map((c) => c.currentRevisionId),
    ...facts.map((f) => f.currentRevisionId), ...assets.map((a) => a.currentRevisionId)]))
  return { signature, chapters, facts, assets }
}
export async function publicationReview(db, user, type, key) {
  const row = await requireResource(db, user, type, key), review = await collectPublication(db, user, type, row)
  return { revision: row.revision, signature: review.signature,
    chapters: review.chapters.map((c) => ({ title: c.data.title, revision: c.revision })),
    facts: review.facts.map((f) => ({ title: f.data.title, status: f.data.status, revision: f.revision })),
    assets: review.assets.map((a) => ({ title: a.data.title, revision: a.revision })) }
}
export async function publication(db, user, type, key, expected, reason, archive = false, manifest) {
  requireAriaAdmin(user); requireRevision(expected)
  return tx(db, async (session) => {
    const row = await requireResource(db, user, type, key, session); checkRevision(row, expected)
    if (archive) return write(db, user, type, row.data, row, reason, session, { archived: true, published: null })
    await checkReferences(db, user, type, row.data, key, session)
    if (type === 'media' && !row.file) fail(422, 'Envie um arquivo validado antes de publicar a mídia.')
    const review = await collectPublication(db, user, type, row, session)
    if (!manifest || manifest !== review.signature) revisionConflict()
    for (const chapter of review.chapters) await checkReferences(db, user, 'chapters', chapter.data, chapter._id, session)
    return write(db, user, type, row.data, row, reason, session, { archived: false, published: {
      revisionId: row.currentRevisionId,
      chapters: review.chapters.map((c) => ({ _id: c._id, revisionId: c.currentRevisionId, title: c.data.title, order: c.data.order })),
      facts: review.facts.map((f) => ({ _id: f._id, revisionId: f.currentRevisionId })),
      assets: review.assets.map((a) => ({ _id: a._id, revisionId: a.currentRevisionId })), at: new Date() } })
  })
}
export async function restore(db, user, type, key, revisionId, expected) {
  requireAriaAdmin(user); requireRevision(expected)
  return tx(db, async (session) => {
    const row = await requireResource(db, user, type, key, session); checkRevision(row, expected)
    const saved = await db.collection('aria_revisions').findOne({ _id: revisionId, owner: user, resourceType: type, resourceId: key }, { session })
    if (!saved) fail(404, 'Revisão indisponível')
    const data = parseResource(type, saved.data); await checkReferences(db, user, type, data, key, session)
    return write(db, user, type, data, row, `Restaurar revisão ${saved.number} como rascunho`, session,
      { archived: false, ...(type === 'media' ? { file: saved.file ?? null } : {}) })
  })
}
export async function chapterView(db, user, entityId, mode = 'draft', before) {
  const entity = await requireResource(db, user, 'entities', entityId)
  if (mode !== 'published') return listResources(db, user, 'chapters', { entityId, before, limit: 100 })
  if (!entity.published) fail(404, 'Documento ainda não publicado.')
  return { items: entity.published.chapters.map((c) => ({ _id: c._id, revisionId: c.revisionId, data: { title: c.title, order: c.order } })), hasMore: false, nextCursor: null }
}
export async function readRevision(db, user, key) {
  requireAriaAdmin(user)
  const saved = await db.collection('aria_revisions').findOne({ _id: key, owner: user })
  if (!saved) fail(404, 'Revisão indisponível')
  await requireResource(db, user, saved.resourceType, saved.resourceId)
  return saved
}
export async function createAriaIndexes(db) {
  await Promise.all([
    createTimelineIndex(db),
    ...[...types].map((type) => collection(db, type).createIndex({ owner: 1, archived: 1, _id: -1 })),
    collection(db, 'entities').createIndex({ owner: 1, 'data.kind': 1, _id: -1 }),
    collection(db, 'chapters').createIndex({ owner: 1, 'data.entityId': 1, _id: -1 }),
    collection(db, 'relations').createIndex({ owner: 1, 'data.from': 1, 'data.to': 1 }),
    collection(db, 'facts').createIndex({ owner: 1, 'data.entityId': 1, _id: -1 }),
    db.collection('aria_revisions').createIndex({ resourceType: 1, resourceId: 1, number: -1 }, { unique: true }),
    db.collection('aria_audit').createIndex({ user: 1, resourceId: 1, createdAt: -1 }),
  ])
}
export async function initialize(db, user) {
  requireAriaAdmin(user); await createAriaIndexes(db)
  const seedId = (name) => digest(`aria:initial:${name}`).slice(0, 24)
  const universe = seedId('The Towers'), world = seedId('Ária')
  return tx(db, async (session) => {
    const seeds = [ ['universe', 'The Towers', null, null], ['world', 'Ária', universe, null],
      ['kingdom', 'Terras Molhadas', world, world], ['campaign-reference', 'A penúltima dívida', world, world],
      ['character', 'Promethia Djanavan', world, world] ]
    for (const [kind, title, parentId, worldId] of seeds) {
      const key = seedId(title), exists = await collection(db, 'entities').findOne({ _id: key }, { session })
      if (exists) { if (exists.owner !== user) fail(409, 'Identidade inicial já utilizada.'); continue }
      const duplicate = await collection(db, 'entities').findOne({ owner: user, 'data.kind': kind, 'data.title': title }, { session })
      if (duplicate) fail(409, `Revise o cadastro já existente de ${title} antes de inicializar.`)
      await write(db, user, 'entities', parseResource('entities', { kind, title, parentId, worldId }),
        null, 'Identidade fornecida pelo proprietário; demais informações ainda não cadastradas.', session, { _id: key })
    }
    return { initialized: true }
  })
}
export async function bootstrap(db, user) {
  requireAriaAdmin(user)
  const counts = Object.fromEntries(await Promise.all([...types].map(async (type) => [type, await collection(db, type).countDocuments({ owner: user, archived: false })])))
  const initialIds = ['The Towers', 'Ária', 'Terras Molhadas', 'A penúltima dívida', 'Promethia Djanavan'].map((name) => digest(`aria:initial:${name}`).slice(0, 24))
  const initialized = await collection(db, 'entities').countDocuments({ owner: user, _id: { $in: initialIds } }) === initialIds.length
  return { universe: 'The Towers', world: 'Ária', adminOnly: true, initialized, counts, entityKinds, categories }
}

export async function mediaUsage(db, user, key) {
  await requireResource(db, user, 'media', key)
  const references = { $or: [{ 'data.coverId': key }, { 'data.blocks.assetId': key }, { 'data.blocks.assetIds': key }] }
  const [entities, chapters, historical] = await Promise.all([
    collection(db, 'entities').countDocuments({ owner: user, ...references }),
    collection(db, 'chapters').countDocuments({ owner: user, ...references }),
    db.collection('aria_revisions').countDocuments({ owner: user, ...references }),
  ])
  return { entities, chapters, historical, unreferenced: entities + chapters + historical === 0 }
}
