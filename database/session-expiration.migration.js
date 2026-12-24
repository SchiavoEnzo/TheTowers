import { idleDeadline } from '../models/session.js'

export async function migrateSessionExpiration(db) {
  const now = new Date()
  // There is no reliable activity history for legacy sessions. Allow one idle window,
  // capped by the old expiration; repeat runs neither extend nor revive a session.
  await db.collection('sessions').updateMany({ absoluteExpires: { $exists: false }, expires: { $gt: now } }, [
    { $set: { absoluteExpires: '$expires', expires: { $min: ['$expires', idleDeadline(now)] } } },
  ])
}
