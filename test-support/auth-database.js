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
      if (key === '$or') return value.some((part) => matches(document, part))
      if (key === '$and') return value.every((part) => matches(document, part))
      const actual = document[key]
      if (value instanceof ObjectId) return actual?.toString() === value.toString()
      if (value && typeof value === 'object') {
        if ('$exists' in value) return (actual !== undefined) === value.$exists
        if ('$gt' in value) return actual > value.$gt
        if ('$in' in value) return value.$in.some((item) => item?.toString() === actual?.toString())
      }
      return actual === value
    })
  }
  function expression(value, row) {
    if (typeof value === 'string' && value.startsWith('$')) return row[value.slice(1)]
    if (!value || typeof value !== 'object' || value instanceof Date) return copy(value)
    if ('$ifNull' in value) return expression(value.$ifNull[0], row) ?? expression(value.$ifNull[1], row)
    const values = (value.$min ?? value.$max).map((item) => expression(item, row))
    return values.reduce((a, b) => value.$min ? a < b ? a : b : a > b ? a : b)
  }
  function apply(row, update) {
    if (Array.isArray(update)) {
      for (const stage of update) {
        if (stage.$set) Object.assign(row, Object.fromEntries(Object.entries(stage.$set).map(([key, value]) => [key, expression(value, row)])))
        if (stage.$unset) for (const key of stage.$unset) delete row[key]
      }
    } else {
      Object.assign(row, copy(update.$set ?? {}))
      for (const [key, value] of Object.entries(update.$inc ?? {})) row[key] = (row[key] ?? 0) + value
    }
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
        apply(row, update)
        return { matchedCount: existing ? 1 : 0, upsertedCount: existing ? 0 : 1 }
      },
      async findOneAndUpdate(filter, update, options = {}) {
        const row = state[name].find((entry) => matches(entry, filter))
        if (!row) return null
        const before = copy(row); apply(row, update)
        return copy(options.returnDocument === 'after' ? row : before)
      },
      async updateMany(filter, update) {
        const rows = state[name].filter((row) => matches(row, filter))
        for (const row of rows) apply(row, update)
        return { matchedCount: rows.length }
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
