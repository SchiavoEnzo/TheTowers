import { authController } from '../controllers/auth.controller.js'

export default [
  { method: 'POST', path: ['register'], public: true, handler: authController.register },
  { method: 'POST', path: ['login'], public: true, handler: authController.login },
  // Compatibility for tabs loaded before the idle rule was removed. No renewal occurs.
  { method: 'POST', path: ['activity'], handler: ({ session, res }) => res.json({
    expires: session.expires, idleExpires: session.expires, inactivityTimeoutEnabled: false,
  }) },
  { method: 'POST', path: ['logout'], handler: authController.logout },
]
