import { z } from 'zod'

const integer = (fallback, min, max) => z.coerce.number().int().min(min).max(max).default(fallback)
const flag = z.enum(['true', 'false']).default('false').transform((value) => value === 'true')
const model = z.string().regex(/^[a-zA-Z0-9._:-]+$/)
const envSchema = z.object({
  AI_PROVIDER: z.enum(['mock', 'openai', 'chatgpt', 'local']).default('mock'),
  OPENAI_API_KEY: z.string().default(''),
  OPENAI_MODEL: model.default('gpt-6.1-terra'),
  OPENAI_ECONOMY_MODEL: model.default('gpt-6-luna'),
  OPENAI_ADVANCED_MODEL: model.default('gpt-6.2-sol'),
  AI_DEFAULT_MODEL: model.default('gpt-6-luna'),
  AI_MONTHLY_BUDGET_USD: z.coerce.number().min(0).max(10000).default(10),
  AI_MAX_PLAYERS: integer(7, 1, 7),
  AI_MAX_INPUT_TOKENS: integer(8000, 2000, 32000),
  AI_MAX_OUTPUT_TOKENS: integer(1200, 300, 4000),
  AI_TARGET_INPUT_TOKENS: integer(4000, 1000, 16000),
  AI_TARGET_OUTPUT_TOKENS: integer(750, 100, 4000),
  AI_REASONING_EFFORT: z.enum(['none', 'low', 'medium', 'high']).default('low'),
  AI_MAX_ROUNDS_PER_HOUR: integer(30, 1, 120),
  AI_MAX_ACTIONS_PER_PLAYER_HOUR: integer(60, 1, 240),
  AI_MAX_CALLS_PER_ROUND: integer(1, 1, 2),
  AI_SNAPSHOT_INTERVAL: integer(10, 1, 100),
  AI_USAGE_TARGET_5H_PERCENT: integer(20, 1, 100),
  AI_USAGE_TARGET_WEEK_PERCENT: integer(20, 1, 100),
  AI_INTERNAL_TOKENS_5H: integer(100000, 1000, 10000000),
  AI_INTERNAL_TOKENS_WEEK: integer(500000, 1000, 100000000),
  AI_OAUTH_ENABLED: flag, AI_OAUTH_HOSTED_APPROVED: flag,
  AI_OAUTH_MULTIPLAYER_APPROVED: flag, AI_PAID_FALLBACK_ENABLED: flag,
  AI_OAUTH_CLIENT_ID: z.string().default(''), AI_OAUTH_REDIRECT_URI: z.string().default(''),
  AI_CREDENTIAL_ENCRYPTION_KEY: z.string().default(''),
  AI_PRICE_OVERRIDES_JSON: z.string().default('{}'),
})

export function architectConfig(env = process.env) {
  const value = envSchema.parse(env)
  return { ...value, economyModel: env.OPENAI_ECONOMY_MODEL || env.AI_DEFAULT_MODEL || value.OPENAI_ECONOMY_MODEL,
    monthlyMicros: Math.floor(value.AI_MONTHLY_BUDGET_USD * 1e6) }
}

// Standard text inference, USD per million tokens; review when changing model.
// Cached input is conservatively charged at the full input rate for the cap.
export const modelPrices = Object.freeze({
  'gpt-6-luna': { input: 0.1, output: 0.5, cached: 0.1 },
  'gpt-6.1-terra': { input: 1, output: 5, cached: 1 },
  'gpt-6.2-sol': { input: 2, output: 10, cached: 2 },
})
export function priceFor(modelId, config) {
  const overrides = z.record(z.string(), z.object({ input: z.number().nonnegative(), output: z.number().nonnegative(), cached: z.number().nonnegative() }).strict())
    .parse(JSON.parse(config.AI_PRICE_OVERRIDES_JSON))
  const price = Object.hasOwn(overrides, modelId) ? overrides[modelId]
    : Object.hasOwn(modelPrices, modelId) ? modelPrices[modelId] : undefined
  if (!price) throw Object.assign(new Error('Configure os preços do modelo antes de habilitá-lo.'), { status: 503 })
  if (price.cached > price.input) throw new Error('Preço em cache maior que o preço de entrada.')
  return price
}
export function selectedModel(tier, config) {
  return ({ economy: config.economyModel ?? config.OPENAI_ECONOMY_MODEL, standard: config.OPENAI_MODEL,
    advanced: config.OPENAI_ADVANCED_MODEL })[tier] ?? config.AI_DEFAULT_MODEL
}
