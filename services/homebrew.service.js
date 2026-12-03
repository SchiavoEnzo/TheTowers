import { listRecords } from './record.service.js'
import { listQuery } from '../utils/query.js'
import { visible } from '../utils/records.js'
import { catalogScope, listPublicTemplates } from './public-template.service.js'

// Keep existing IDs and references while exposing objects and money in Homebrew.
export async function listHomebrewCatalog(db, user, query) {
  if (catalogScope(query) === 'public') return listPublicTemplates(db, query)
  if (query.category === 'object' || query.category === 'money') {
    return listRecords(db, user, query.category === 'object' ? 'objects' : 'money', query)
  }
  if (query.category) return listRecords(db, user, 'homebrews', query)
  const filter = { kind: { $in: ['homebrews', 'objects', 'money'] }, owner: user,
    ...listQuery('homebrews', { before: query.before }) }
  if (query.q) {
    const name = listQuery('homebrews', { q: query.q })['data.name']
    filter.$or = [{ 'data.name': name }, { 'data.caractheristics.name': name }]
  }
  const documents = await db.collection('records').find(filter).sort({ _id: -1 }).limit(100).toArray()
  return documents.map(visible)
}
