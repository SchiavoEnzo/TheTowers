import { newId } from '../utils/records.js'
import { fail } from '../utils/errors.js'
import { initializeGate, transaction } from './store.js'
import { priceFor } from './config.js'

export const monthKey = (now) => now.toISOString().slice(0, 7)
export async function initializeBudget(db, campaign, now = new Date()) {
  const ledger = db.collection('architect_budgets'), month = monthKey(now)
  for (const _id of [`global:${month}`, `${campaign}:${month}`]) await initializeGate(ledger, _id, { spent: 0, reserved: 0, revision: 0 })
}
export function usageCost(usage, price) {
  // reasoning is already included in output; never count it twice.
  return Math.ceil((usage.input - usage.cached) * price.input + usage.cached * price.cached + usage.output * price.output)
}
export async function reserveUsage(db, game, user, model, provider, config, session, now = new Date()) {
  const price = priceFor(model, config), paid = provider === 'openai'
  const amount = paid ? Math.ceil((config.AI_MAX_INPUT_TOKENS * price.input + config.AI_MAX_OUTPUT_TOKENS * price.output) * 1.1) : 0
  const ledger = db.collection('architect_budgets'), month = monthKey(now)
  // Lock the common monthly ledger even for subscription requests: serializes
  // rolling internal-window checks and concurrent campaign reservations.
  const global = await ledger.findOne({ _id: `global:${month}` }, { session })
  const local = await ledger.findOne({ _id: `${game._id}:${month}` }, { session })
  if (!global || !local) fail(503, 'Orçamento não inicializado.')
  await ledger.updateOne({ _id: global._id }, { $inc: { revision: 1 } }, { session })
  if (await db.collection('architect_usage').countDocuments({ user, created: { $gte: new Date(now.getTime() - 3600000) } }, { session }) >= config.AI_MAX_ROUNDS_PER_HOUR)
    fail(429, 'Limite de gerações por hora do responsável atingido.')
  if (global.spent + global.reserved + amount > config.monthlyMicros ||
      local.spent + local.reserved + amount > Math.floor(game.settings.monthlyBudgetUsd * 1e6))
    fail(429, 'Orçamento de IA esgotado. Histórico, inventário e chat continuam disponíveis.')
  if (provider === 'chatgpt') {
    const connection = await db.collection('architect_connections').findOne({ _id: user }, { session })
    if (connection?.blocked) fail(429, 'Provedor ChatGPT limitado. Verifique o uso oficial e reconecte antes de retomar.')
    if ((connection?.manualUsage?.fiveHourPercent ?? 0) >= config.AI_USAGE_TARGET_5H_PERCENT ||
      (connection?.manualUsage?.weekPercent ?? 0) >= config.AI_USAGE_TARGET_WEEK_PERCENT)
      fail(429, 'Alerta manual de franquia atingiu a política interna. Atualize a medição antes de retomar.')
    const since = new Date(now.getTime() - 7 * 86400000)
    const previous = await db.collection('architect_usage').find({ user, provider, created: { $gte: since } }, { session }).limit(10001).toArray()
    if (previous.length > 10000) fail(429, 'Limite interno semanal de chamadas atingido.')
    const tokens = (row) => row.usage ? row.usage.input + row.usage.output : row.reservedTokens
    const projected = config.AI_MAX_INPUT_TOKENS + config.AI_MAX_OUTPUT_TOKENS
    if (previous.reduce((sum, row) => sum + tokens(row), 0) + projected > config.AI_INTERNAL_TOKENS_WEEK ||
      previous.filter(({ created }) => created > new Date(now.getTime() - 5 * 3600000))
        .reduce((sum, row) => sum + tokens(row), 0) + projected > config.AI_INTERNAL_TOKENS_5H)
      fail(429, 'Limite interno de consumo atingido. Nenhum horário de renovação oficial foi presumido.')
  }
  for (const _id of [global._id, local._id]) await ledger.updateOne({ _id }, { $inc: { reserved: amount } }, { session })
  const reservation = { _id: newId(), campaign: game._id, round: game.round, user, model, provider,
    created: now, month, reservedMicros: amount, reservedTokens: provider === 'mock' ? 0 : config.AI_MAX_INPUT_TOKENS + config.AI_MAX_OUTPUT_TOKENS,
    price, status: 'reserved', usage: null, usageSource: 'unknown', chargedMicros: 0 }
  await db.collection('architect_usage').insertOne(reservation, { session })
  return reservation
}
export async function settleUsage(db, reservationId, usage, status, responseId = null) {
  return transaction(db, async (session) => {
    const logs = db.collection('architect_usage'), row = await logs.findOne({ _id: reservationId }, { session })
    if (!row || row.status !== 'reserved') return
    const projectedApiMicros = usage ? usageCost(usage, row.price) : Math.ceil(row.reservedTokens * Math.max(row.price.input, row.price.output))
    const charged = row.provider === 'openai' ? usage ? projectedApiMicros : row.reservedMicros : 0
    for (const _id of [`global:${row.month}`, `${row.campaign}:${row.month}`])
      await db.collection('architect_budgets').updateOne({ _id }, { $inc: { reserved: -row.reservedMicros, spent: charged } }, { session })
    await logs.updateOne({ _id: row._id, status: 'reserved' }, { $set: { usage,
      usageSource: row.provider === 'mock' ? 'mock' : usage ? 'reported' : 'unknown', status,
      chargedMicros: charged, projectedApiMicros, responseId, settled: new Date() } }, { session })
  })
}
export async function reconcileKnownUsage(db, user) {
  const pending = await db.collection('architect_usage').find({ user, status: 'reserved' }).limit(100).toArray()
  for (const log of pending) {
    const round = await db.collection('architect_rounds').findOne({ campaign: log.campaign, number: log.round })
    if (round?.status === 'resolved' && round.receipt)
      await settleUsage(db, log._id, round.receipt.usage, 'completed', round.receipt.responseId)
  }
}
export async function usageReport(db, campaign, owner, config) {
  await reconcileKnownUsage(db, owner)
  const now = new Date(), month = monthKey(now)
  const [logs, global, local, connection, calibrations] = await Promise.all([
    db.collection('architect_usage').find({ campaign, created: { $gte: new Date(now.getTime() - 7 * 86400000) } }).sort({ created: -1 }).toArray(),
    db.collection('architect_budgets').findOne({ _id: `global:${month}` }),
    db.collection('architect_budgets').findOne({ _id: `${campaign}:${month}` }),
    db.collection('architect_connections').findOne({ _id: owner }),
    db.collection('architect_calibrations').find({ user: owner }).sort({ created: -1, _id: -1 }).limit(20).toArray(),
  ])
  const totals = (rows) => rows.reduce((total, row) => {
    total.calls += 1; total.input += row.usage?.input ?? 0; total.cached += row.usage?.cached ?? 0
    total.output += row.usage?.output ?? 0; total.reasoning += row.usage?.reasoning ?? 0
    total.unknown += row.usageSource === 'unknown' ? 1 : 0
    total.estimatedApiUsd += (row.projectedApiMicros ?? 0) / 1e6
    return total
  }, { calls: 0, input: 0, cached: 0, output: 0, reasoning: 0, unknown: 0, estimatedApiUsd: 0 })
  const fiveHours = totals(logs.filter(({ created }) => created > new Date(now.getTime() - 5 * 3600000)))
  const sevenDays = totals(logs.filter(({ created }) => created > new Date(now.getTime() - 7 * 86400000)))
  const group = (key) => Object.fromEntries([...new Set(logs.map((row) => row[key]))].map((value) => [value, totals(logs.filter((row) => row[key] === value))]))
  let calibrationComparison = null
  if (calibrations.length >= 2) {
    const [after, before] = calibrations
    const completeWindow = before.created >= new Date(now.getTime() - 7 * 86400000)
    const measured = totals(logs.filter(({ created }) => created >= before.created && created <= after.created))
    const delta = after.fiveHourPercent - before.fiveHourPercent, tokens = measured.input + measured.output
    calibrationComparison = { from: before.created, to: after.created, deltaFiveHourPoints: delta,
      deltaWeekPoints: after.weekPercent - before.weekPercent, reportedCampaignTokens: tokens,
      completeWindow, experimentalTokensPerObservedPoint: completeWindow && delta > 0 && !measured.unknown && tokens > 0 ? tokens / delta : null,
      officialQuotaEstimate: null }
  }
  return { provider: config.AI_PROVIDER, monthlyLimitUsd: config.AI_MONTHLY_BUDGET_USD,
    globalSpentUsd: (global?.spent ?? 0) / 1e6, globalReservedUsd: (global?.reserved ?? 0) / 1e6,
    campaignSpentUsd: (local?.spent ?? 0) / 1e6, campaignReservedUsd: (local?.reserved ?? 0) / 1e6,
    alert: (global?.spent ?? 0) + (global?.reserved ?? 0) >= config.monthlyMicros * 0.8,
    fiveHours, sevenDays, byModel: group('model'), byPayer: group('user'), byRound: group('round'),
    projectionNext30RoundsUsd: sevenDays.calls ? sevenDays.estimatedApiUsd / sevenDays.calls * 30 : null,
    officialRemaining: null, manualUsage: connection?.manualUsage ?? null,
    internalTargets: { fiveHoursPercent: config.AI_USAGE_TARGET_5H_PERCENT, weekPercent: config.AI_USAGE_TARGET_WEEK_PERCENT },
    truncated: false, comparisonWindow: 'seven_days',
    calibrations: calibrations.map(({ fiveHourPercent, weekPercent, note, created }) => ({ fiveHourPercent, weekPercent, note, created })),
    calibrationComparison,
    recent: logs.slice(0, 50).map(({ _id, round, model, provider, status, usage, usageSource, chargedMicros, projectedApiMicros, created }) =>
      ({ _id, round, model, provider, status, usage, usageSource, chargedUsd: chargedMicros / 1e6, projectedApiUsd: (projectedApiMicros ?? 0) / 1e6, created })),
  }
}
