export const idleTimeoutMs = 10 * 60 * 1000
export const sessionLifetimeMs = 24 * 60 * 60 * 1000

export function idleDeadline(now) {
  return new Date(now.getTime() + idleTimeoutMs)
}
