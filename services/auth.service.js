import { activeSession, idleDeadline, sessionLifetimeMs } from '../models/session.js'
import { credentials } from '../models/account.model.js'
import { token, digest, hashPassword, verifyPassword } from '../utils/crypto.js'
import { fail } from '../utils/errors.js'
import { authLimits, initializeRegistrationGate, insertLimitedAccount, limitError, lockAccountSessions } from './auth-limits.service.js'

export async function actor(db, req) {
  const raw = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
  if (!raw) fail(401, 'Token obrigatório')
  const session = await db.collection('sessions').findOne({
    _id: digest(raw),
    ...activeSession(new Date()),
  })
  if (!session) fail(401, 'Sessão inválida')
  return session
}

// Only an explicit activity signal renews the idle window. Polling and downloads do not.
export async function renewSession(db, authenticated) {
  const now = new Date()
  const absoluteExpires = { $ifNull: ['$absoluteExpires', '$expires'] }
  const session = await db.collection('sessions').findOneAndUpdate({
    _id: authenticated._id, ...activeSession(now),
  }, [{ $set: {
    absoluteExpires,
    expires: { $min: [absoluteExpires, { $max: ['$expires', idleDeadline(now)] }] },
    lastActivityAt: { $max: [{ $ifNull: ['$lastActivityAt', now] }, now] },
  } }], { returnDocument: 'after' })
  if (!session) fail(401, 'Sessão inválida')
  return { expires: session.absoluteExpires, idleExpires: session.expires }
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
    if (await sessions.countDocuments({ user, ...activeSession(now) }, { session }) >= authLimits.sessionsPerAccount)
      limitError('sessions')
    const raw = token(), expires = new Date(now.getTime() + sessionLifetimeMs), idleExpires = idleDeadline(now)
    await sessions.insertOne({ _id: digest(raw), user, expires: idleExpires, absoluteExpires: expires,
      lastActivityAt: now, created: now }, { session })
    return { token: raw, expires, idleExpires }
  }))
}

export async function logout(db, session) {
  await db.collection('sessions').deleteOne({ _id: session._id })
}
