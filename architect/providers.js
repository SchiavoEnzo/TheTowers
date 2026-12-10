import OpenAI from 'openai'
import { zodTextFormat } from 'openai/helpers/zod'
import { narrativeSchema } from './schemas.js'
import { developerInstructions } from './context.js'
import { OAuthConnection } from './oauth.js'
import { fail } from '../utils/errors.js'

export const outputFormat = zodTextFormat(narrativeSchema, 'architect_round')
export const schemaBytes = Buffer.byteLength(JSON.stringify(outputFormat.schema))
export class AIProvider {
  async prepare() { throw new Error('Provedor não implementado.') }
  async generate() { throw new Error('Provedor não implementado.') }
}
export class MockAIProvider extends AIProvider {
  name = 'mock'
  async prepare(request) { return request }
  async generate({ context, model }) {
    const names = context.characters.map(({ name }) => name).join(', ')
    const checks = context.outcomes.filter(({ check }) => check).map(({ check }) => `${check.success ? 'Sucesso' : 'Falha'}: ${check.total} contra ${check.difficulty}.`).join(' ')
    const output = { narration: `Rodada ${context.round}. ${names} encontram novos sinais em ${context.location || 'um caminho ainda desconhecido'}. ` +
      (checks || 'As intenções do grupo abrem novas possibilidades.') + ' Uma passagem e um vestígio oferecem caminhos distintos; a decisão pertence aos agentes.',
    npcDialogues: [{ npcId: 'viajante', name: 'Viajante', text: 'Posso descrever o caminho, mas a escolha será de vocês.' }],
    proposedStateChanges: context.round === 1 ? [{ kind: 'objective', text: 'Investigar os sinais e escolher o próximo caminho.' }] : [],
    requiredChecks: [], combatEvents: [], relationshipUpdates: [], questUpdates: context.round === 1 ? [{ id: 'primeiros-sinais', title: 'Primeiros sinais',
      description: 'Explorar as possibilidades apresentadas ao grupo.', status: 'active' }] : [],
    memoryUpdates: [{ layer: 'permanent', text: `O grupo tomou decisões na rodada ${context.round}.`, recipients: [] }],
    privateEvents: [], nextActions: ['Investigar os sinais', 'Conversar com o viajante', 'Propor outro caminho'], roundStatus: 'continue' }
    return { output, usage: { input: 0, cached: 0, output: 0, reasoning: 0 }, usageSource: 'mock', responseId: `mock-${context.round}`, model }
  }
}
export function normalizeUsage(usage) {
  if (!usage || !Number.isSafeInteger(usage.input_tokens) || !Number.isSafeInteger(usage.output_tokens) ||
      usage.input_tokens < 0 || usage.output_tokens < 0) return null
  const cached = usage.input_tokens_details?.cached_tokens ?? 0, reasoning = usage.output_tokens_details?.reasoning_tokens ?? 0
  if (!Number.isSafeInteger(cached) || cached < 0 || !Number.isSafeInteger(reasoning) || reasoning < 0) return null
  return { input: usage.input_tokens, output: usage.output_tokens,
    cached: Math.min(usage.input_tokens, cached), reasoning: Math.min(usage.output_tokens, reasoning) }
}
export class OpenAIApiProvider extends AIProvider {
  name = 'openai'
  constructor(config, { client, clientFactory = (options) => new OpenAI(options) } = {}) {
    super(); this.config = config
    this.client = client ?? (config.OPENAI_API_KEY ? clientFactory({ apiKey: config.OPENAI_API_KEY,
      baseURL: 'https://api.openai.com/v1', maxRetries: 0, timeout: 45000 }) : null)
  }
  payload(request) {
    return { model: request.model, store: false, stream: true, instructions: developerInstructions +
      `\nProduza cerca de ${this.config.AI_TARGET_OUTPUT_TOKENS} tokens, incluindo todos os campos.`,
    input: request.input, text: { format: outputFormat }, reasoning: { effort: this.config.AI_REASONING_EFFORT },
    max_output_tokens: this.config.AI_MAX_OUTPUT_TOKENS }
  }
  async discover() {
    if (!this.client) fail(503, 'Configure OPENAI_API_KEY apenas no backend.')
    try {
      const catalog = await this.client.models.list()
      return (catalog.data ?? []).map(({ id }) => id)
    } catch { fail(503, 'Não foi possível consultar os modelos disponíveis. Verifique a credencial no servidor.') }
  }
  async prepare(request) {
    if (!(await this.discover()).includes(request.model)) fail(503, 'O modelo configurado não está disponível para esta credencial.')
    const body = this.payload(request)
    let count
    try { count = await this.client.responses.inputTokens.count({ model: body.model, input: body.input,
      instructions: body.instructions, text: body.text, reasoning: body.reasoning }) }
    catch { fail(503, 'Não foi possível validar o tamanho do contexto na API. Nenhuma geração foi iniciada.') }
    if (!Number.isSafeInteger(count.input_tokens) || count.input_tokens > this.config.AI_MAX_INPUT_TOKENS)
      fail(413, 'A contagem oficial de entrada excede o limite da campanha.')
    return { ...request, measuredInputTokens: count.input_tokens }
  }
  async generate(request) {
    let text = '', usage = null, completed = false, responseId = null
    try {
      const stream = await this.client.responses.create(this.payload(request))
      for await (const event of stream) {
        if (event.type === 'response.output_text.delta') {
          text += event.delta
          if (text.length > 40000) { stream.controller?.abort(); throw new Error('Saída excede o limite local.') }
        }
        if (event.response?.usage) usage = normalizeUsage(event.response.usage)
        if (event.type === 'response.completed') { completed = true; responseId = event.response.id }
        if (['response.failed', 'response.incomplete', 'error'].includes(event.type)) throw new Error('Geração não concluída.')
      }
      if (!completed) throw new Error('Stream interrompido antes da conclusão.')
      // Parse/validate only after completion; no model text is sent directly to clients.
      return { output: JSON.parse(text), usage, usageSource: usage ? 'reported' : 'unknown', responseId, model: request.model }
    } catch (error) {
      // Credentials, raw prompts and upstream error bodies never leave this boundary.
      throw Object.assign(new Error(error.status === 429 ? 'Provedor limitado. Verifique seu consumo antes de retomar.' : 'Geração indisponível, incompleta ou inválida. A rodada foi preservada.'),
        { status: error.status === 429 ? 429 : 503, usage, limited: error.status === 429 })
    }
  }
}
export class ChatGPTSubscriptionProvider extends OpenAIApiProvider {
  name = 'chatgpt'
  constructor(config, db, owner, dependencies = {}) {
    // Do not construct an API-key client or silently fall back to it.
    super({ ...config, OPENAI_API_KEY: '' }, dependencies)
    this.config = config; this.owner = owner; this.oauth = dependencies.oauth ?? new OAuthConnection(db, config)
    this.clientFactory = dependencies.clientFactory ?? ((options) => new OpenAI(options))
  }
  payload(request) {
    const { max_output_tokens, ...compatible } = super.payload(request)
    return compatible
  }
  async discover() {
    const accessToken = await this.oauth.token(this.owner)
    this.client ??= this.clientFactory({ apiKey: accessToken, baseURL: 'https://api.openai.com/v1', maxRetries: 0, timeout: 45000 })
    // The OAuth catalog uses models[].slug rather than the API-key data[].id.
    try {
      const catalog = await this.client.get('/models')
      return (catalog.models ?? []).filter(({ visibility }) => visibility === 'list').map(({ slug }) => slug)
    } catch { fail(503, 'Não foi possível consultar os modelos da conta ChatGPT conectada.') }
  }
  async prepare(request) {
    if (!(await this.discover()).includes(request.model)) fail(503, 'Modelo indisponível na conta ChatGPT conectada.')
    // No input-token-count endpoint is assumed authorized for subscription usage.
    if (request.estimatedInputTokens > this.config.AI_MAX_INPUT_TOKENS) fail(413, 'Contexto excede o limite conservador de entrada.')
    return request
  }
}
export class LocalAIProvider extends AIProvider {
  name = 'local'
  async prepare() { fail(503, 'Provedor local reservado; nenhum endpoint local foi configurado.') }
}
export function createProvider(config, db, owner, dependencies = {}) {
  switch (config.AI_PROVIDER) {
    case 'openai': return new OpenAIApiProvider(config, dependencies)
    case 'chatgpt': return new ChatGPTSubscriptionProvider(config, db, owner, dependencies)
    case 'local': return new LocalAIProvider()
    default: return new MockAIProvider()
  }
}
