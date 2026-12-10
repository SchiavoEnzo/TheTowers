import * as architect from '../architect/service.js'
import { architectConfig } from '../architect/config.js'
import { OAuthConnection } from '../architect/oauth.js'

const cookieName = 'architect_oauth_attempt'
const cookie = (value, age) => `${cookieName}=${value}; Path=/api/architect/oauth/callback; HttpOnly; SameSite=Lax; Secure; Max-Age=${age}`
export const architectController = {
  async create({ db, user, req, res }) { return res.status(201).json(await architect.createArchitectCampaign(db, user, req.body)) },
  async read({ db, user, params, req, res }) { return res.json(await architect.campaignView(db, user, params.id, req.query)) },
  async action({ db, user, params, req, res }) { return res.json(await architect.sendAction(db, user, params.id, req.body)) },
  async chat({ db, user, params, req, res }) { return res.json(await architect.sendChat(db, user, params.id, req.body)) },
  async resolve({ db, user, params, req, res }) { return res.json(await architect.resolveRound(db, user, params.id, req.body)) },
  async command({ db, user, params, req, res }) { return res.json(await architect.adminCommand(db, user, params.id, req.body)) },
  async settings({ db, user, params, req, res }) { return res.json(await architect.changeSettings(db, user, params.id, req.body)) },
  async usage({ db, user, params, res }) { return res.json(await architect.reportUsage(db, user, params.id)) },
  async leave({ db, user, params, res }) { await architect.leaveArchitectCampaign(db, user, params.id); return res.status(204).end() },
  async connection({ db, user, res }) { return res.json(await new OAuthConnection(db, architectConfig()).status(user)) },
  async connect({ db, user, res }) {
    const started = await new OAuthConnection(db, architectConfig()).start(user)
    res.setHeader('Set-Cookie', cookie(started.state, 600))
    return res.json({ url: started.url })
  },
  async disconnect({ db, user, res }) { return res.json(await new OAuthConnection(db, architectConfig()).disconnect(user)) },
  async manualUsage({ db, user, req, res }) { return res.json(await architect.saveManualUsage(db, user, req.body)) },
  async callback({ db, req, res }) {
    const state = req.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1)
    const config = architectConfig()
    const target = config.AI_OAUTH_REDIRECT_URI ? new URL('/architect?conexao=concluida', config.AI_OAUTH_REDIRECT_URI) : null
    try {
      await new OAuthConnection(db, config).callback(req.query, state)
      res.setHeader('Set-Cookie', cookie('', 0))
      return res.redirect(303, target.href)
    } catch {
      res.setHeader('Set-Cookie', cookie('', 0))
      if (target) { target.search = '?conexao=recusada'; return res.redirect(303, target.href) }
      return res.status(400).json({ error: 'Conexão ChatGPT não concluída.' })
    }
  },
}
