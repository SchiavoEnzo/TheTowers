import { createRecordController } from './record.controller.js'
import { listHomebrewCatalog } from '../services/homebrew.service.js'

export const homebrewsController = {
  ...createRecordController('homebrews'),
  async list({ db, user, req, res }) {
    return res.json(await listHomebrewCatalog(db, user, req.query))
  },
}
