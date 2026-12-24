// Roll back only idle-limited sessions that are still valid. Never recreate or
// revive expired/revoked sessions, and never extend the original 24-hour deadline.
export async function restoreSessionExpiration(db) {
  const now = new Date()
  await db.collection('sessions').updateMany({ expires: { $gt: now }, absoluteExpires: { $gt: now } }, [
    { $set: { expires: '$absoluteExpires' } },
    { $unset: ['absoluteExpires', 'lastActivityAt'] },
  ])
}
