import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { z } from 'zod'
import { fail } from '../utils/errors.js'
import { initializeGate, rateLimit } from './store.js'

export const usageSettingsUrl = 'https://chatgpt.com/#settings/Usage'
const issuer = 'https://auth.openai.com', resource = 'https://api.openai.com/v1'
const scopes = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'
const tokenSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1).optional(),
  id_token: z.string().optional(), token_type: z.string().regex(/^bearer$/i), expires_in: z.number().positive().max(604800),
  scope: z.string().optional() })
const hash = (value) => createHash('sha256').update(value).digest('hex')
const random = () => randomBytes(32).toString('base64url')
export async function verifyOpenAIIdentity(token, audience, nonce, keys) {
  const jwks = keys ?? createRemoteJWKSet(new URL(issuer + '/.well-known/jwks.json'), { timeoutDuration: 10000 })
  const { payload } = await jwtVerify(token, jwks, { issuer, audience, algorithms: ['RS256'], requiredClaims: ['sub', 'exp', 'iat', 'nonce'] })
  if (payload.nonce !== nonce) throw new Error('Nonce OAuth inválido.')
  return payload
}
export function oauthAllowed(config) {
  return config.AI_OAUTH_ENABLED && config.AI_OAUTH_HOSTED_APPROVED && !!config.AI_OAUTH_CLIENT_ID && !!config.AI_OAUTH_REDIRECT_URI
}
function ensureAllowed(config) {
  if (!oauthAllowed(config)) fail(503, 'Conexão ChatGPT desativada: exige cliente e callback aprovados para hospedagem remota.')
  if (config.AI_OAUTH_CLIENT_ID === 'dynamic_agent_client') fail(503, 'O fluxo de registro local não autoriza este cliente hospedado.')
  const callback = new URL(config.AI_OAUTH_REDIRECT_URI)
  if (callback.protocol !== 'https:' || callback.username || callback.password || callback.search || callback.hash ||
    callback.pathname !== '/api/architect/oauth/callback') fail(503, 'Callback OAuth remoto inválido.')
  encryptionKey(config)
}
function encryptionKey(config) {
  if (!/^[a-fA-F0-9]{64}$/.test(config.AI_CREDENTIAL_ENCRYPTION_KEY)) fail(503, 'Configure uma chave de criptografia de 32 bytes em hexadecimal.')
  return Buffer.from(config.AI_CREDENTIAL_ENCRYPTION_KEY, 'hex')
}
export function encryptCredentials(value, user, config) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey(config), iv)
  cipher.setAAD(Buffer.from(`architect:${user}`))
  const data = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()])
  return { version: 1, iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') }
}
export function decryptCredentials(value, user, config) {
  if (value.version !== 1) fail(503, 'Versão de credencial não suportada.')
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(config), Buffer.from(value.iv, 'base64'))
  decipher.setAAD(Buffer.from(`architect:${user}`)); decipher.setAuthTag(Buffer.from(value.tag, 'base64'))
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.data, 'base64')), decipher.final()]).toString())
}
async function readJson(response) {
  const data = await response.text()
  if (data.length > 65536) throw new Error('Resposta OAuth excede o limite.')
  const parsed = JSON.parse(data)
  if (!response.ok) throw Object.assign(new Error('Autorização OpenAI indisponível ou revogada.'), { status: response.status, oauthError: parsed.error })
  return parsed
}
export class OAuthConnection {
  constructor(db, config, { fetcher = fetch, verifyIdentity, now = () => new Date() } = {}) {
    this.db = db; this.config = config; this.fetcher = fetcher; this.now = now
    this.verifyIdentity = verifyIdentity ?? verifyOpenAIIdentity
  }
  async status(user) {
    const saved = await this.db.collection('architect_connections').findOne({ _id: user })
    return { enabled: oauthAllowed(this.config), multiplayerApproved: this.config.AI_OAUTH_MULTIPLAYER_APPROVED,
      connected: !!saved?.credentials && saved.status === 'connected',
      canDisconnect: !!saved?.credentials || !!saved?.subject,
      planPermission: saved?.planPermission === true, subject: saved?.subject ?? null,
      status: saved?.status ?? 'disconnected', usageSettingsUrl, manualUsage: saved?.manualUsage ?? null,
      officialRemaining: null }
  }
  async start(user) {
    ensureAllowed(this.config)
    await rateLimit(this.db, `oauth:${user}`, 10)
    const hosts = this.db.collection('architect_hosts')
    await initializeGate(hosts, 'host', { hostId: 'urn:uuid:' + randomUUID() })
    const hostId = (await hosts.findOne({ _id: 'host' })).hostId
    const state = random(), nonce = random(), verifier = random(), challenge = createHash('sha256').update(verifier).digest('base64url')
    const url = new URL(issuer + '/api/accounts/authorize')
    for (const [key, value] of Object.entries({ client_id: this.config.AI_OAUTH_CLIENT_ID,
      response_type: 'code', redirect_uri: this.config.AI_OAUTH_REDIRECT_URI, scope: scopes, resource,
      state, nonce, code_challenge: challenge, code_challenge_method: 'S256', ext_agent_host_id: hostId })) url.searchParams.set(key, value)
    await this.db.collection('architect_oauth_attempts').insertOne({ _id: hash(state), user,
      expires: new Date(this.now().getTime() + 600000),
      sealed: encryptCredentials({ nonce, verifier, clientId: this.config.AI_OAUTH_CLIENT_ID }, user, this.config) })
    return { url: url.href, state }
  }
  async callback(query, cookieState) {
    ensureAllowed(this.config)
    const state = z.string().regex(/^[a-zA-Z0-9_-]{43}$/).parse(query.state)
    if (typeof cookieState !== 'string' || cookieState.length !== state.length ||
      !timingSafeEqual(Buffer.from(state), Buffer.from(cookieState))) fail(400, 'Estado OAuth inválido.')
    const attempt = await this.db.collection('architect_oauth_attempts').findOneAndDelete({ _id: hash(state), expires: { $gt: this.now() } })
    if (!attempt) fail(400, 'Tentativa OAuth expirada ou já utilizada.')
    if (query.error) fail(400, 'Autorização ChatGPT recusada. Sua conta TheTowers permanece conectada.')
    const pending = decryptCredentials(attempt.sealed, attempt.user, this.config)
    if (query.client_id && query.client_id !== pending.clientId) fail(400, 'Cliente OAuth diferente do registrado.')
    const code = z.string().min(1).max(4096).parse(query.code)
    const response = await this.fetcher(issuer + '/api/accounts/oauth/token', { method: 'POST',
      signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', client_id: pending.clientId, code,
        code_verifier: pending.verifier, redirect_uri: this.config.AI_OAUTH_REDIRECT_URI, resource }) })
    const tokens = tokenSchema.parse(await readJson(response))
    if (!tokens.id_token) fail(403, 'Identidade ChatGPT não verificável.')
    const identity = await this.verifyIdentity(tokens.id_token, pending.clientId, pending.nonce)
    if (!identity.sub || identity.iss !== issuer || identity.nonce !== pending.nonce) fail(403, 'Identidade ChatGPT inválida.')
    const granted = tokens.scope?.split(' ') ?? []
    const planPermission = granted.includes('chatgpt.tokens.use.direct') && granted.includes('resource.invoke')
    // One selected registration per TheTowers user; reject identity substitution.
    const previous = await this.db.collection('architect_connections').findOne({ _id: attempt.user })
    if (previous?.subject && previous.subject !== identity.sub) fail(409, 'Desconecte a conta ChatGPT anterior antes de vincular outra identidade.')
    const credentials = encryptCredentials({ ...tokens, clientId: pending.clientId, scopes: granted }, attempt.user, this.config)
    await this.db.collection('architect_connections').updateOne({ _id: attempt.user }, { $set: {
      subject: identity.sub, clientId: pending.clientId, credentials, planPermission, status: 'connected',
      expires: new Date(this.now().getTime() + tokens.expires_in * 1000), refreshLease: null, blocked: false, updated: this.now(),
    } }, { upsert: true })
    return attempt.user
  }
  async token(user) {
    ensureAllowed(this.config)
    const connections = this.db.collection('architect_connections'), saved = await connections.findOne({ _id: user })
    if (!saved?.credentials || !saved.planPermission || saved.status !== 'connected') fail(403, 'Conecte uma conta ChatGPT elegível com permissão de uso do plano.')
    if (saved.blocked) fail(429, 'O provedor ChatGPT atingiu um limite. Reconecte após verificar o uso oficial; não há fallback pago automático.')
    const tokens = decryptCredentials(saved.credentials, user, this.config)
    if (saved.expires > new Date(this.now().getTime() + 60000)) return tokens.access_token
    if (!tokens.refresh_token) fail(403, 'Reconecte a conta ChatGPT para renovar a autorização.')
    const lease = random(), now = this.now()
    const locked = await connections.updateOne({ _id: user, refreshLease: null, status: 'connected' },
      { $set: { refreshLease: lease, refreshStarted: now } })
    if (!locked.matchedCount) fail(409, 'Renovação em andamento ou interrompida. Reconecte se ela não concluir; não repetimos um refresh token possivelmente rotacionado.')
    try {
      const response = await this.fetcher(issuer + '/api/accounts/oauth/token', { method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', client_id: tokens.clientId, refresh_token: tokens.refresh_token, resource }) })
      const refreshed = tokenSchema.parse(await readJson(response)), granted = refreshed.scope?.split(' ') ?? tokens.scopes
      const result = await connections.updateOne({ _id: user, refreshLease: lease, status: 'connected' }, { $set: {
        credentials: encryptCredentials({ ...tokens, ...refreshed, scopes: granted }, user, this.config),
        expires: new Date(this.now().getTime() + refreshed.expires_in * 1000), refreshLease: null,
        planPermission: granted.includes('chatgpt.tokens.use.direct') && granted.includes('resource.invoke'),
      } })
      if (!result.matchedCount) fail(409, 'A conexão foi alterada durante a renovação.')
      if (!granted.includes('chatgpt.tokens.use.direct') || !granted.includes('resource.invoke')) fail(403, 'Permissão de uso do plano ausente.')
      return refreshed.access_token
    } catch {
      await connections.updateOne({ _id: user, refreshLease: lease }, { $set: { status: 'reauthorize', credentials: null, refreshLease: null } })
      fail(403, 'Não foi possível renovar a conexão ChatGPT. Reconecte a conta.')
    }
  }
  async disconnect(user) {
    const connections = this.db.collection('architect_connections'), saved = await connections.findOne({ _id: user })
    // Disable first, so an in-flight refresh cannot restore a disconnected session.
    await connections.updateOne({ _id: user }, { $set: { status: 'disconnected', credentials: null,
      planPermission: false, subject: null, refreshLease: null, blocked: false } })
    let revoked = !saved?.credentials
    if (saved?.credentials) {
      try {
        const token = decryptCredentials(saved.credentials, user, this.config)
        const metadata = await readJson(await this.fetcher(issuer + '/.well-known/openid-configuration', { signal: AbortSignal.timeout(10000) }))
        const endpoint = new URL(metadata.revocation_endpoint)
        if (endpoint.origin !== issuer) throw new Error('Issuer inválido.')
        const response = await this.fetcher(endpoint, { method: 'POST', signal: AbortSignal.timeout(10000),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: token.refresh_token ?? token.access_token,
            token_type_hint: token.refresh_token ? 'refresh_token' : 'access_token', client_id: token.clientId }) })
        revoked = response.status === 200
      } catch { revoked = false }
    }
    return { disconnected: true, remoteRevocationConfirmed: revoked && !saved?.refreshLease, usageSettingsUrl }
  }
}
