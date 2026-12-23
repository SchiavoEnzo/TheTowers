import { idleDeadline } from '../models/session.js'

export async function migrateSessionExpiration(db) {
  const now = new Date()
  // Legacy sessions have no activity history. Allow one idle window, capped by their original expiry.
  await db.collection('sessions').updateMany({ absoluteExpires: { $exists: false }, expires: { $gt: now } }, [
    { $set: { absoluteExpires: '$expires', expires: { $min: ['$expires', idleDeadline(now)] } } },
  ])
}
