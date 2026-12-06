import { z } from 'zod'
import { publication, templateData, templateKinds } from '../models/public-template.model.js'
import { listQuery } from '../utils/query.js'
import { fail } from '../utils/errors.js'
import { digest } from '../utils/crypto.js'
import { saveRecord } from './record.service.js'

const scope = z.enum(['mine', 'public'])
export const catalogScope = (query) => scope.parse(query.scope ?? 'mine')

export function publicTemplate(document) {
  return { _id: document._id, kind: document.kind, data: document.data,
    visibility: 'public', ...(document.source ? { source: document.source } : {}) }
}

export async function listPublicTemplates(db, query) {
  const filter = { kind: { $in: templateKinds }, ...listQuery('homebrews', { before: query.before }) }
  if (query.category === 'object' || query.category === 'money') {
    filter.kind = query.category === 'object' ? 'objects' : 'money'
  } else if (query.category === 'threat') {
    filter.$and = [{ $or: [{ kind: 'threats' }, { kind: 'homebrews', 'data.category': 'threat' }] }]
  } else if (query.category) {
    filter.kind = 'homebrews'
    filter['data.category'] = z.enum(['ability', 'ritual', 'item', 'threat']).parse(query.category)
  }
  if (query.q) {
    const name = listQuery('homebrews', { q: query.q })['data.name']
    filter.$or = [{ 'data.name': name }, { 'data.caractheristics.name': name }]
  }
  if (query.class) filter['data.extras.rules.classes'] = z.enum(['combatente', 'especialista', 'ocultista']).parse(query.class)
  if (query.track) filter['data.extras.rules.track'] = z.string().trim().min(1).max(100).parse(query.track)
  const documents = await db.collection('public').find(filter).sort({ _id: -1 }).limit(100).toArray()
  return documents.map(publicTemplate)
}

export async function getPublicTemplate(db, key) {
  const document = await db.collection('public').findOne({ _id: key, kind: { $in: templateKinds } })
  if (!document) fail(404, 'Modelo público indisponível')
  return publicTemplate(document)
}

export async function copyPublicTemplate(db, user, key) {
  const document = await getPublicTemplate(db, key)
  const data = templateData(document.kind, document.data, true)
  if (document.kind === 'homebrews' && document.source) data.extras.source = document.source
  return saveRecord(db, user, document.kind, data, undefined, { copyingTemplate: true })
}

export async function publishTemplate(db, user, input) {
  const { kind, recordId } = publication.parse(input)
  const record = await db.collection('records').findOne({ _id: recordId, kind, owner: user })
  if (!record) fail(404, 'Registro indisponível para publicação')
  const document = { _id: digest(`public-template:${kind}:${recordId}`).slice(0, 24), kind,
    data: templateData(kind, record.data), source: { type: 'community' } }
  // A publication is an independent snapshot. Publishing it again is idempotent.
  await db.collection('public').updateOne({ _id: document._id }, { $setOnInsert: document }, { upsert: true })
  return getPublicTemplate(db, document._id)
}
