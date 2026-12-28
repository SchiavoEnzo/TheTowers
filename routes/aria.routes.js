import { z } from 'zod'
import { listTimeline } from '../aria/timeline.js'
import * as service from '../aria/service.js'
import { requireAriaAdmin } from '../aria/policy.js'
import { sendImage } from '../aria/media.js'
import { publicationSchema } from '../aria/schemas.js'
import { requestRevision } from '../utils/revision.js'
import { rateLimit } from '../architect/store.js'

const route = (method, path, handler) => ({ method, path, handler: async (context) => {
  requireAriaAdmin(context.user)
  if (method !== 'GET') await rateLimit(context.db, `aria:write:${context.user}`, 600)
  return handler(context)
} })
const data = async (res, value) => { const result = await value; if (Number.isInteger(result.revision)) res.setHeader('ETag', `"${result.revision}"`); return res.json(result) }
export default [
  route('GET', ['timeline'], ({ db, user, req, res }) => data(res, listTimeline(db, user, req.query))),
  route('GET', ['bootstrap'], ({ db, user, res }) => data(res, service.bootstrap(db, user))),
  route('POST', ['initialize'], ({ db, user, res }) => data(res, service.initialize(db, user))),
  route('GET', ['revisions', ':id'], ({ db, user, params, res }) => data(res, service.readRevision(db, user, params.id))),
  route('GET', ['entities', ':id', 'chapters'], ({ db, user, params, req, res }) => data(res, service.chapterView(db, user, params.id, req.query.mode, req.query.before))),
  route('GET', ['media', ':id', 'file'], ({ db, user, params, req, res }) => sendImage(db, user, params.id, req.query.variant, res,
    req.query.revisionId ? z.string().regex(/^[a-f0-9]{24}$/).parse(req.query.revisionId) : undefined)),
  route('GET', ['media', ':id', 'usage'], ({ db, user, params, res }) => data(res, service.mediaUsage(db, user, params.id))),
  ...['entities', 'chapters', 'facts', 'relations', 'media'].flatMap((type) => [
    route('GET', [type], ({ db, user, req, res }) => data(res, service.listResources(db, user, type, req.query))),
    route('POST', [type], ({ db, user, req, res }) => data(res.status(201), service.saveResource(db, user, type, req.body))),
    route('GET', [type, ':id'], ({ db, user, params, req, res }) => data(res, service.readResource(db, user, type, params.id, req.query.mode))),
    route('PUT', [type, ':id'], ({ db, user, params, req, res }) => data(res, service.saveResource(db, user, type, req.body, params.id, requestRevision(req)))),
    route('GET', [type, ':id', 'revisions'], ({ db, user, params, req, res }) => data(res, service.revisions(db, user, type, params.id, req.query.before))),
    route('GET', [type, ':id', 'review'], ({ db, user, params, res }) => data(res, service.publicationReview(db, user, type, params.id))),
    ...['publish', 'archive'].map((action) => route('POST', [type, ':id', action], ({ db, user, params, req, res }) =>
      data(res, service.publication(db, user, type, params.id, requestRevision(req), publicationSchema.parse(req.body).reason, action === 'archive', publicationSchema.parse(req.body).manifest)))),
    route('POST', [type, ':id', 'restore'], ({ db, user, params, req, res }) => data(res, service.restore(db, user, type, params.id,
      z.object({ revisionId: z.string().regex(/^[a-f0-9]{24}$/) }).strict().parse(req.body).revisionId, requestRevision(req)))),
  ]),
]
