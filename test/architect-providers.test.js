import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPair, SignJWT } from 'jose'
import { architectConfig, priceFor } from '../architect/config.js'
import { OAuthConnection, decryptCredentials, encryptCredentials, verifyOpenAIIdentity } from '../architect/oauth.js'
import { OpenAIApiProvider, ChatGPTSubscriptionProvider, LocalAIProvider, MockAIProvider, createProvider } from '../architect/providers.js'
import { architectDatabase } from '../test-support/architect-database.js'

const user = 'a'.repeat(24), other = 'b'.repeat(24)
const config = () => architectConfig({ AI_PROVIDER: 'chatgpt', AI_OAUTH_ENABLED: 'true', AI_OAUTH_HOSTED_APPROVED: 'true',
  AI_OAUTH_CLIENT_ID: 'oaiapp_test_registered', AI_OAUTH_REDIRECT_URI: 'https://towers.example/api/architect/oauth/callback', AI_CREDENTIAL_ENCRYPTION_KEY: '01'.repeat(32) })
const tokenResponse = (values = {}) => new Response(JSON.stringify({ access_token: 'access-test', refresh_token: 'refresh-test',
  id_token: 'identity-test', expires_in: 3600, token_type: 'Bearer', scope: 'openid resource.invoke chatgpt.tokens.use.direct', ...values }), { status: 200 })
async function connected({ granted = true, fetcher, clock } = {}) {
  const f = architectDatabase(), cfg = config()
  let nonce
  const oauth = new OAuthConnection(f.db, cfg, { fetcher: fetcher ?? (async () => tokenResponse(granted ? {} : { scope: 'openid' })),
    now: clock, verifyIdentity: async (_token, audience, expected) => {
      assert.equal(audience, cfg.AI_OAUTH_CLIENT_ID); nonce = expected
      return { iss: 'https://auth.openai.com', sub: 'subject-test', nonce: expected }
    } })
  const start = await oauth.start(user)
  await oauth.callback({ state: start.state, code: 'authorization-test' }, start.state)
  return { ...f, cfg, oauth, start, nonce }
}

test('OAuth usa PKCE/state/nonce, valida consentimento e cifra tokens sem retorná-los ao navegador', async () => {
  const f = await connected()
  const url = new URL(f.start.url)
  assert.equal(url.origin, 'https://auth.openai.com'); assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(url.searchParams.get('nonce'), f.nonce)
  assert.equal((await f.oauth.status(user)).planPermission, true)
  assert.ok(!JSON.stringify(await f.oauth.status(user)).includes('access-test'))
  assert.ok(!JSON.stringify(f.state.architect_connections).includes('refresh-test'))
  assert.equal(await f.oauth.token(user), 'access-test')
  assert.throws(() => decryptCredentials(f.state.architect_connections[0].credentials, other, f.cfg))
  await assert.rejects(f.oauth.callback({ state: f.start.state, code: 'replay' }, f.start.state), { status: 400 })
  const denied = await connected({ granted: false })
  assert.equal((await denied.oauth.status(user)).planPermission, false)
  await assert.rejects(denied.oauth.token(user), { status: 403 })
})

test('recusa, state inválido e hospedagem sem aprovação não concedem conexão', async () => {
  const { db } = architectDatabase()
  const disabled = new OAuthConnection(db, architectConfig({}))
  await assert.rejects(disabled.start(user), { status: 503 })
  const cfg = config(), oauth = new OAuthConnection(db, cfg)
  let start = await oauth.start(user)
  await assert.rejects(oauth.callback({ state: start.state, error: 'access_denied' }, 'x'.repeat(43)), { status: 400 })
  await assert.rejects(oauth.callback({ state: start.state, error: 'access_denied' }, start.state), { status: 400 })
  assert.equal((await oauth.status(user)).connected, false)
  start = await oauth.start(user)
  await assert.rejects(oauth.callback({ state: start.state, code: 'x', client_id: 'another-client' }, start.state), { status: 400 })
})

test('ID token verifica assinatura, issuer, audience, nonce e expiração', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const sign = (values = {}, audience = 'registered', expiry = '2m') => new SignJWT({ nonce: 'expected', ...values })
    .setProtectedHeader({ alg: 'RS256' }).setIssuer('https://auth.openai.com').setAudience(audience).setSubject('user')
    .setIssuedAt().setExpirationTime(expiry).sign(privateKey)
  assert.equal((await verifyOpenAIIdentity(await sign(), 'registered', 'expected', publicKey)).sub, 'user')
  await assert.rejects(verifyOpenAIIdentity(await sign({ nonce: 'other' }), 'registered', 'expected', publicKey))
  await assert.rejects(verifyOpenAIIdentity(await sign({}, 'wrong'), 'registered', 'expected', publicKey))
  await assert.rejects(verifyOpenAIIdentity(await sign({}, 'registered', '1s ago'), 'registered', 'expected', publicKey))
})

test('refresh expirado é serializado, rotaciona credenciais e grant revogado exige reconexão', async () => {
  let now = new Date(), refreshCalls = 0, release
  const wait = new Promise((resolve) => { release = resolve })
  const f = await connected({ clock: () => now, fetcher: async (_url, options) => {
    if (options.body.get('grant_type') === 'refresh_token') { refreshCalls++; await wait; return tokenResponse({ access_token: 'access-new', refresh_token: 'refresh-new' }) }
    return tokenResponse()
  } })
  now = new Date(now.getTime() + 3700000)
  const first = f.oauth.token(user)
  await new Promise((r) => setImmediate(r))
  await assert.rejects(f.oauth.token(user), { status: 409 })
  release(); assert.equal(await first, 'access-new'); assert.equal(refreshCalls, 1)
  assert.equal(decryptCredentials(f.state.architect_connections[0].credentials, user, f.cfg).refresh_token, 'refresh-new')
  now = new Date(now.getTime() + 3700000)
  f.oauth.fetcher = async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 })
  await assert.rejects(f.oauth.token(user), { status: 403 })
  assert.equal(f.state.architect_connections[0].credentials, null)
  assert.equal(f.state.architect_connections[0].status, 'reauthorize')
})

test('revogação usa endpoint descoberto; falha remota ainda desconecta localmente', async () => {
  const f = await connected()
  f.oauth.fetcher = async (url, options) => {
    if (String(url).includes('openid-configuration')) return new Response(JSON.stringify({ revocation_endpoint: 'https://auth.openai.com/api/accounts/oauth/revoke' }))
    assert.equal(options.body.get('token_type_hint'), 'refresh_token'); return new Response('', { status: 200 })
  }
  assert.equal((await f.oauth.disconnect(user)).remoteRevocationConfirmed, true)
  assert.equal((await f.oauth.status(user)).connected, false)
  const second = await connected(); second.oauth.fetcher = async () => { throw new Error('offline') }
  assert.equal((await second.oauth.disconnect(user)).remoteRevocationConfirmed, false)
  assert.equal((await second.oauth.status(user)).connected, false)
})

test('Responses API usa schema estrito; OAuth usa payload próprio sem campos incompatíveis nem fallback pago', async () => {
  const configApi = architectConfig({ AI_PROVIDER: 'openai', OPENAI_API_KEY: 'test-only-not-a-real-key' }), payloads = []
  const output = (await new MockAIProvider().generate({ context: { characters: [], outcomes: [], round: 1 }, model: 'gpt-6-luna' })).output
  const client = { models: { list: async () => ({ data: [{ id: 'gpt-6-luna' }] }) },
    get: async () => ({ models: [{ slug: 'gpt-6-luna', visibility: 'list' }] }),
    responses: { inputTokens: { count: async () => ({ input_tokens: 1000 }) },
      async *create(payload) { payloads.push(payload); yield { type: 'response.output_text.delta', delta: JSON.stringify(output) };
        yield { type: 'response.completed', response: { id: 'response-test', usage: { input_tokens: 1000, output_tokens: 100,
          input_tokens_details: { cached_tokens: 500 }, output_tokens_details: { reasoning_tokens: 10 } } } } } } }
  const request = { model: 'gpt-6-luna', input: [{ role: 'user', content: 'dados' }], estimatedInputTokens: 1000 }
  const api = new OpenAIApiProvider(configApi, { client })
  await api.generate(await api.prepare(request))
  assert.equal(payloads[0].max_output_tokens, 1200); assert.equal(payloads[0].text.format.strict, true)
  const subscription = new ChatGPTSubscriptionProvider(config(), {}, user, { client, oauth: { token: async () => 'oauth-test' } })
  const result = await subscription.generate(await subscription.prepare(request))
  assert.equal(result.usage.cached, 500); assert.equal(result.usage.reasoning, 10)
  const forbidden = ['max_output_tokens', 'previous_response_id', 'metadata', 'temperature', 'background', 'conversation']
  for (const key of forbidden) assert.equal(key in payloads[1], false)
  assert.equal(payloads[1].store, false); assert.equal(payloads[1].stream, true)
  assert.ok(!payloads[1].input.some(({ role }) => role === 'system'))
  await assert.rejects(api.prepare({ ...request, model: 'unavailable' }), { status: 503 })
  assert.ok(createProvider(architectConfig({ AI_PAID_FALLBACK_ENABLED: 'true' }), {}, user) instanceof MockAIProvider)
  await assert.rejects(new LocalAIProvider().prepare(), { status: 503 })
})

test('erros de descoberta não expõem credenciais nem corpos do provedor', async () => {
  const client = { models: { async list() { throw Object.assign(new Error('Incorrect API key: sk-secret-test'), { status: 401 }) } } }
  const provider = new OpenAIApiProvider(architectConfig({}), { client })
  await assert.rejects(provider.prepare({ model: 'gpt-6-luna' }), (error) => error.status === 503 && !error.message.includes('sk-secret'))
  for (const model of ['__proto__', 'constructor', 'toString', 'unknown-model'])
    assert.throws(() => priceFor(model, architectConfig({})), { status: 503 })
})
