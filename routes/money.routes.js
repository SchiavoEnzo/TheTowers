import { moneyController } from '../controllers/money.controller.js'
import { resourceRoutes } from '../utils/routes.js'

export default [
  ...resourceRoutes(moneyController),
  { method: 'PUT', path: [':id', 'balance'], handler: moneyController.setBalance },
  { method: 'DELETE', path: [':id', 'balance'], handler: moneyController.removeBalance },
]
