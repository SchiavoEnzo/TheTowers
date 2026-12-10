import { authLimits, lockAccountSessions } from '../services/auth-limits.service.js'

const migrationId = 'account-sessions-limit-2-v1'

// Apply once when adopting the new rule. New logins never evict other sessions;
// only legacy excess is pruned, retaining the two furthest expiry dates.
export async function migrateSessionLimit(db) {
  const migrations = db.collection('migrations')
  if ((await migrations.findOne({ _id: migrationId }))?.completed) return
  const accounts = db.collection('accounts')
  for await (const account of accounts.find({}, { projection: { _id: 1 } })) {
    await db.client.withSession((session) => session.withTransaction(async () => {
      await lockAccountSessions(db, account._id, session)
      const sessions = db.collection('sessions')
      const active = await sessions.find({ user: account._id.toString(), expires: { $gt: new Date() } }, { session })
        .sort({ expires: -1, _id: -1 }).skip(authLimits.sessionsPerAccount)
        .project({ _id: 1 }).toArray()
      if (active.length) await sessions.deleteMany({ _id: { $in: active.map(({ _id }) => _id) } }, { session })
    }))
  }
  try {
    await migrations.updateOne({ _id: migrationId }, { $set: { completed: true } }, { upsert: true })
  } catch (error) {
    if (error.code !== 11000 || !(await migrations.findOne({ _id: migrationId }))?.completed) throw error
  }
}
