import { createRecordController } from './record.controller.js'
import { changeCharacterMoney } from '../services/money.service.js'
import { requestRevision } from '../utils/revision.js'

export const moneyController = {
  ...createRecordController('money'),
  async setBalance({ db, user, params, req, res }) {
    return res.json(await changeCharacterMoney(db, user, params.id, req.body, false, requestRevision(req)))
  },
  async removeBalance({ db, user, params, req, res }) {
    return res.json(await changeCharacterMoney(db, user, params.id, req.body, true, requestRevision(req)))
  },
}
