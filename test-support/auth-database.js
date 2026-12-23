import { ObjectId } from 'mongodb'

// Small transactional fixture for account/session rules. Real isolation and
// concurrent registrations are also checked by scripts/verify-mongodb.js.
export function authDatabase(initial = {}) {
  const state = { accounts: [], sessions: [], quotas: [], migrations: [], ...initial }
  const copy = (value) => value instanceof ObjectId ? new ObjectId(value.toHexString())
    : value instanceof Date ? new Date(value) : Array.isArray(value) ? value.map(copy)
      : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)])) : value
  function matches(document, filter = {}) {
    return Object.entries(filter).every(([key, value]) => {
      const actual = document[key]
      if (value instanceof ObjectId) return actual?.toString() === value.toString()
      if (value && typeof value === 'object') {
        if ('$gt' in value) return actual > value.$gt
        if ('$in' in value) return value.$in.some((item) => item?.toString() === actual?.toString())
      }
      return actual === value
    })
  }
  let queue = Promise.resolve()
  const db = { client: { withSession: (callback) => callback({ async withTransaction(callback) {
    const previous = queue
    let release
    queue = new Promise((resolve) => { release = resolve })
    await previous
    const snapshot = copy(state)
    try { return await callback() }
    catch (error) { Object.assign(state, snapshot); throw error }
    finally { release() }
  } }) }, collection(name) {
    if (!Object.hasOwn(state, name)) throw new Error('Coleção inesperada: ' + name)
    return {
      async findOne(filter) { return copy(state[name].find((row) => matches(row, filter)) ?? null) },
      // Renewal and migration pipelines are exercised against MongoDB in the integration suite.
      async findOneAndUpdate(filter) { return copy(state[name].find((row) => matches(row, filter)) ?? null) },
      async countDocuments(filter) { return state[name].filter((row) => matches(row, filter)).length },
      async insertOne(document) {
        if (name === 'accounts' && state.accounts.some(({ email }) => email === document.email))
          throw Object.assign(new Error('Email repetido'), { code: 11000 })
        const stored = { ...copy(document), _id: document._id ?? new ObjectId() }
        state[name].push(stored)
        return { insertedId: stored._id }
      },
      async updateOne(filter, update, options) {
        let row = state[name].find((entry) => matches(entry, filter))
        const existing = !!row
        if (!row && options?.upsert) { row = { ...copy(filter), ...copy(update.$setOnInsert) }; state[name].push(row) }
        if (!row) return { matchedCount: 0 }
        Object.assign(row, copy(update.$set ?? {}))
        for (const [key, value] of Object.entries(update.$inc ?? {})) row[key] = (row[key] ?? 0) + value
        return { matchedCount: existing ? 1 : 0, upsertedCount: existing ? 0 : 1 }
      },
      async deleteOne(filter) {
        const index = state[name].findIndex((row) => matches(row, filter))
        if (index >= 0) state[name].splice(index, 1)
      },
      async deleteMany(filter) { state[name] = state[name].filter((row) => !matches(row, filter)) },
      find(filter) {
        let rows = state[name].filter((row) => matches(row, filter)), skip = 0
        return {
          sort(sort) { rows.sort((a, b) => { for (const [key, direction] of Object.entries(sort)) {
            if (a[key] < b[key]) return -direction
            if (a[key] > b[key]) return direction
          } return 0 }); return this },
          skip(value) { skip = value; return this }, project() { return this },
          async toArray() { return copy(rows.slice(skip)) },
          async *[Symbol.asyncIterator]() { yield* copy(rows.slice(skip)) },
        }
      },
    }
  } }
  return { db, state }
}
