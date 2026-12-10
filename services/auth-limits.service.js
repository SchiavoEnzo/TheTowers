import { fail } from '../utils/errors.js'

export const authLimits = Object.freeze({ accounts: 12, sessionsPerAccount: 2 })
const registrationGate = 'account-registration'

export function limitError(kind) {
  const account = kind === 'accounts'
  throw Object.assign(new Error(account
    ? 'O limite de 12 contas foi atingido. Novos cadastros estão encerrados.'
    : 'Esta conta já possui duas sessões ativas. Saia de uma delas ou aguarde sua expiração para entrar.'),
  { status: account ? 403 : 409, code: account ? 'ACCOUNT_LIMIT_REACHED' : 'SESSION_LIMIT_REACHED' })
}

export async function initializeRegistrationGate(db) {
  const quotas = db.collection('quotas')
  try {
    await quotas.updateOne({ _id: registrationGate }, { $setOnInsert: { revision: 0 } }, { upsert: true })
  } catch (error) {
    // Another instance may initialize the singleton at the same time.
    if (error.code !== 11000 || !(await quotas.findOne({ _id: registrationGate }))) throw error
  }
}

// Call only inside the transaction that creates the account. Updating the same
// gate serializes registrations across every serverless instance; a standalone
// count followed by insert would allow concurrent requests to exceed the cap.
export async function insertLimitedAccount(db, data, session) {
  const locked = await db.collection('quotas').updateOne({ _id: registrationGate },
    { $inc: { revision: 1 } }, { session })
  if (locked.matchedCount !== 1) fail(503, 'Não foi possível verificar o limite de contas.')
  const accounts = db.collection('accounts')
  if (await accounts.countDocuments({}, { session }) >= authLimits.accounts) limitError('accounts')
  return accounts.insertOne(data, { session })
}

export async function lockAccountSessions(db, accountId, session) {
  const result = await db.collection('accounts').updateOne({ _id: accountId },
    { $inc: { sessionRevision: 1 } }, { session })
  if (result.matchedCount !== 1) fail(401, 'Credenciais inválidas')
}
