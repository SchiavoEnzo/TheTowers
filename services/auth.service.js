import { credentials } from '../models/account.model.js'
import { token, digest, hashPassword, verifyPassword } from '../utils/crypto.js'
import { fail } from '../utils/errors.js'
import { authLimits, initializeRegistrationGate, insertLimitedAccount, limitError, lockAccountSessions } from './auth-limits.service.js'

export async function actor(db, req) {
  const raw = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
  if (!raw) fail(401, 'Token obrigatório')
  const session = await db.collection('sessions').findOne({
    _id: digest(raw),
    expires: { $gt: new Date() },
  })
  if (!session) fail(401, 'Sessão inválida')
  return session
}

export async function register(db, input) {
  const { email, password } = credentials.parse(input)
  const salt = token()
  const hash = await hashPassword(password, salt)
  const profile = { name: null, image: null }
  await initializeRegistrationGate(db)
  const result = await db.client.withSession((session) => session.withTransaction(() =>
    insertLimitedAccount(db, { email, salt, hash, profile }, session)))
  return { id: result.insertedId, email, profile }
}

export async function login(db, input) {
  const { email, password } = credentials.parse(input)
  const account = await db.collection('accounts').findOne({ email })
  if (!(await verifyPassword(password, account))) fail(401, 'Credenciais inválidas')
  return db.client.withSession((session) => session.withTransaction(async () => {
    await lockAccountSessions(db, account._id, session)
    const sessions = db.collection('sessions'), now = new Date(), user = account._id.toString()
    // TTL cleanup is asynchronous; expired documents must not occupy slots.
    if (await sessions.countDocuments({ user, expires: { $gt: now } }, { session }) >= authLimits.sessionsPerAccount)
      limitError('sessions')
    const raw = token(), expires = new Date(now.getTime() + 86400000)
    await sessions.insertOne({ _id: digest(raw), user, expires, created: now }, { session })
    return { token: raw, expires }
  }))
}

export async function logout(db, session) {
  await db.collection('sessions').deleteOne({ _id: session._id })
}
