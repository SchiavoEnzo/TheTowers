export const idleTimeoutMs = 15 * 60 * 1000
export const sessionLifetimeMs = 24 * 60 * 60 * 1000
export const idleDeadline = (now) => new Date(now.getTime() + idleTimeoutMs)

export const activeSession = (now) => ({ expires: { $gt: now },
  $or: [{ absoluteExpires: { $exists: false } }, { absoluteExpires: { $gt: now } }] })
