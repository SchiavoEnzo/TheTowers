import auth from './auth.routes.js'
import profile from './profile.routes.js'
import beings from './being.routes.js'
import agents from './agent.routes.js'
import threats from './threat.routes.js'
import objects from './object.routes.js'
import money from './money.routes.js'
import locals from './local.routes.js'
import dates from './date.routes.js'
import campaigns from './campaign.routes.js'
import homebrews from './homebrew.routes.js'
import publicTemplates from './public.routes.js'
import architect from './architect.routes.js'
import aria from './aria.routes.js'
import { requireAriaAdmin } from '../aria/policy.js'
import { id } from '../models/shared.js'
import { actor } from '../services/auth.service.js'
import { agentClassCatalog } from '../services/agent-class.service.js'
import { agentOriginCatalog } from '../services/agent-origin.service.js'
import { agentProgressionCatalog } from '../services/character-progression.service.js'
import { fail } from '../utils/errors.js'

export const routes = {
  auth, profile, beings, agents, threats, objects, money, locals, dates, campaigns, homebrews,
  public: publicTemplates, architect, aria,
  'agent-classes': [{ method: 'GET', path: [], handler: ({ res }) => res.json(agentClassCatalog) }],
  'agent-origins': [{ method: 'GET', path: [], handler: ({ res }) => res.json(agentOriginCatalog) }],
  'agent-progression': [{ method: 'GET', path: [], handler: ({ res }) => res.json(agentProgressionCatalog) }],
}

export async function dispatch(db, parts, req, res, session) {
  if (!Array.isArray(parts) || !parts.length || !Object.hasOwn(routes, parts[0]))
    fail(404, 'Rota inexistente')
  const [resource, ...segments] = parts
  const matches = routes[resource].filter((route) =>
    route.path.length === segments.length && route.path.every(
      (part, index) => part === ':id' || part === segments[index],
    ),
  )
  if (!matches.length) fail(404, 'Rota inexistente')
  // Prefer literal endpoints (e.g. architect/connection) over :id matches.
  matches.sort((a, b) => a.path.filter((part) => part === ':id').length - b.path.filter((part) => part === ':id').length)
  const route = matches.find(({ method }) => method === req.method)
  if (!route) {
    res.setHeader('Allow', [...new Set(matches.map(({ method }) => method))].join(', '))
    fail(405, 'Método indisponível')
  }
  const authenticated = route.public ? null : session ?? await actor(db, req)
  if (resource === 'aria') requireAriaAdmin(authenticated?.user)
  const params = {}
  route.path.forEach((part, index) => {
    if (part === ':id') params.id = id.parse(segments[index])
  })
  return route.handler({ db, req, res, params, session: authenticated, user: authenticated?.user })
}
