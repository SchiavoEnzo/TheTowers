import { renewSession } from '../services/auth.service.js'
import { authController } from '../controllers/auth.controller.js'

export default [
  { method: 'POST', path: ['register'], public: true, handler: authController.register },
  { method: 'POST', path: ['login'], public: true, handler: authController.login },
  { method: 'POST', path: ['activity'], handler: async ({ db, session, res }) => res.json(await renewSession(db, session)) },
  { method: 'POST', path: ['logout'], handler: authController.logout },
]
