import { listPublicTemplates, getPublicTemplate, copyPublicTemplate, publishTemplate } from '../services/public-template.service.js'

export default [
  { method: 'GET', path: [], handler: async ({ db, req, res }) => res.json(await listPublicTemplates(db, req.query)) },
  { method: 'POST', path: [], handler: async ({ db, user, req, res }) => res.status(201).json(await publishTemplate(db, user, req.body)) },
  { method: 'GET', path: [':id'], handler: async ({ db, params, res }) => res.json(await getPublicTemplate(db, params.id)) },
  { method: 'POST', path: [':id', 'copy'], handler: async ({ db, user, params, res }) => {
    const record = await copyPublicTemplate(db, user, params.id)
    return res.status(201).json(record)
  } },
]
