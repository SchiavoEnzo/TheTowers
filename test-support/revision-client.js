// Existing route fixtures behave like an editor retaining the last snapshot it
// received. Dedicated concurrency tests supply stale/missing headers explicitly.
const snapshots = new WeakMap()
const keyFor = (path, body) => path.endsWith('/balance') ? `${body.kind}/${body.character}` : path
export function revisionHeaders(db, path, method, body, headers = {}) {
  if (!['PUT', 'DELETE'].includes(method)) return headers
  const revision = snapshots.get(db)?.get(keyFor(path, body)) ?? 0
  return { 'if-match': `"${revision}"`, ...headers }
}
export function rememberRevision(db, path, body, input) {
  if (!body?._id || body.revision === undefined) return
  if (!snapshots.has(db)) snapshots.set(db, new Map())
  const key = path.endsWith('/balance') ? keyFor(path, input) : `${path.split('/')[0]}/${body._id}`
  snapshots.get(db).set(key, body.revision)
}
