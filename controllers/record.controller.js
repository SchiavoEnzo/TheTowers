import * as records from '../services/record.service.js'
import { requestRevision } from '../utils/revision.js'

// As entidades compartilham o CRUD, mas podem acrescentar ações no próprio controller.
export function createRecordController(kind) {
  return {
    async list({ db, user, req, res }) {
      return res.json(await records.listRecords(db, user, kind, req.query))
    },
    async read({ db, user, params, res }) {
      const record = await records.getRecord(db, user, kind, params.id)
      res.setHeader('ETag', `"${record.revision}"`)
      return res.json(record)
    },
    async create({ db, user, req, res }) {
      return res.status(201).json(await records.saveRecord(db, user, kind, req.body))
    },
    async update({ db, user, params, req, res }) {
      return res.json(await records.saveRecord(db, user, kind, req.body, params.id,
        { expectedRevision: requestRevision(req) }))
    },
    async remove({ db, user, params, req, res }) {
      await records.deleteRecord(db, user, kind, params.id, requestRevision(req))
      return res.status(204).end()
    },
  }
}
