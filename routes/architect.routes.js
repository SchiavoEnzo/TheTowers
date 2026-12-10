import { architectController as c } from '../controllers/architect.controller.js'
export default [
  { method: 'POST', path: [], handler: c.create },
  { method: 'GET', path: ['connection'], handler: c.connection },
  { method: 'POST', path: ['connection'], handler: c.connect },
  { method: 'DELETE', path: ['connection'], handler: c.disconnect },
  { method: 'POST', path: ['usage-observation'], handler: c.manualUsage },
  { method: 'GET', path: ['oauth', 'callback'], handler: c.callback, public: true },
  { method: 'GET', path: [':id'], handler: c.read },
  { method: 'POST', path: [':id', 'actions'], handler: c.action },
  { method: 'POST', path: [':id', 'chat'], handler: c.chat },
  { method: 'POST', path: [':id', 'resolve'], handler: c.resolve },
  { method: 'POST', path: [':id', 'commands'], handler: c.command },
  { method: 'PUT', path: [':id', 'settings'], handler: c.settings },
  { method: 'GET', path: [':id', 'usage'], handler: c.usage },
  { method: 'POST', path: [':id', 'leave'], handler: c.leave },
]
