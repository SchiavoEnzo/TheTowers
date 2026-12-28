import { isDeepStrictEqual } from 'node:util'

// Transactional test double. Real MongoDB verification separately exercises
// write conflicts, unique indexes, sessions and driver semantics.
export function architectDatabase(initial = {}) {
  const state = structuredClone(initial), indexes = {}, copy = structuredClone
  const read = (row, key) => key.split('.').reduce((value, name) => value?.[name], row)
  const equal = (a, b) => Array.isArray(a) && !Array.isArray(b) ? a.some((entry) => equal(entry, b)) : isDeepStrictEqual(a, b)
  function matches(row, filter = {}) {
    return Object.entries(filter).every(([key, expected]) => {
      if (key === '$or') return expected.some((part) => matches(row, part))
      if (key === '$and') return expected.every((part) => matches(row, part))
      const actual = read(row, key)
      if (expected && typeof expected === 'object' && !(expected instanceof Date) && !Array.isArray(expected)) {
        return Object.entries(expected).every(([op, value]) => ({
          $gt: () => actual > value, $gte: () => actual >= value, $lt: () => actual < value, $lte: () => actual <= value,
          $ne: () => !equal(actual, value), $in: () => value.some((item) => equal(actual, item)),
          $exists: () => (actual !== undefined) === value,
        })[op]?.() ?? equal(actual, expected))
      }
      return expected === null ? actual == null : equal(actual, expected)
    })
  }
  function set(row, key, value) {
    const parts = key.split('.'), last = parts.pop()
    const parent = parts.reduce((value, key) => value[key] ??= {}, row)
    parent[last] = copy(value)
  }
  function unique(name, row, previous) {
    const definitions = [['_id'], ...(indexes[name] ?? [])]
    for (const keys of definitions) if (state[name].some((existing) => existing !== previous && keys.every((key) => equal(read(existing, key), read(row, key)))))
      throw Object.assign(new Error('Duplicate test index'), { code: 11000 })
  }
  let queue = Promise.resolve(), undo = null
  const db = { client: { withSession: (callback) => callback({ async withTransaction(callback) {
    const previous = queue; let release
    queue = new Promise((resolve) => { release = resolve }); await previous
    undo = []
    try { return await callback() }
    catch (error) { for (const restore of undo.reverse()) restore(); throw error }
    finally { undo = null; release() }
  } }) }, collection(name) {
    state[name] ??= []
    return {
      async createIndex(fields, options = {}) { if (options.unique) (indexes[name] ??= []).push(Object.keys(fields)); return 'test-index' },
      async findOne(filter) { return copy(state[name].find((row) => matches(row, filter)) ?? null) },
      async findOneAndDelete(filter) {
        const index = state[name].findIndex((row) => matches(row, filter))
        return index < 0 ? null : copy(state[name].splice(index, 1)[0])
      },
      async countDocuments(filter = {}) { return state[name].filter((row) => matches(row, filter)).length },
      async insertOne(row, options) {
        unique(name, row); const stored = copy(row); state[name].push(stored)
        if (undo && options?.session) undo.push(() => { const index = state[name].indexOf(stored); if (index >= 0) state[name].splice(index, 1) })
        return { insertedId: row._id }
      },
      async updateOne(filter, update, options = {}) {
        let row = state[name].find((row) => matches(row, filter)), inserted = false
        if (!row && options.upsert) { row = { ...copy(filter), ...copy(update.$setOnInsert ?? {}) }; unique(name, row); state[name].push(row); inserted = true }
        if (!row) return { matchedCount: 0 }
        if (undo && options.session) {
          const previous = copy(row), stored = row
          undo.push(inserted ? () => { const index = state[name].indexOf(stored); if (index >= 0) state[name].splice(index, 1) }
            : () => { for (const key of Object.keys(stored)) delete stored[key]; Object.assign(stored, previous) })
        }
        for (const [key, value] of Object.entries(update.$set ?? {})) set(row, key, value)
        for (const [key, value] of Object.entries(update.$inc ?? {})) set(row, key, (read(row, key) ?? 0) + value)
        for (const [key, value] of Object.entries(update.$pull ?? {})) set(row, key, (read(row, key) ?? []).filter((item) =>
          value?.$in ? !value.$in.some((target) => equal(item, target)) : !equal(item, value)))
        unique(name, row, row)
        return { matchedCount: inserted ? 0 : 1, upsertedCount: inserted ? 1 : 0 }
      },
      async deleteOne(filter) { const index = state[name].findIndex((row) => matches(row, filter)); if (index >= 0) state[name].splice(index, 1); return { deletedCount: index >= 0 ? 1 : 0 } },
      async deleteMany(filter) { state[name] = state[name].filter((row) => !matches(row, filter)) },
      find(filter = {}) {
        let order = {}, limit = Infinity, skip = 0
        return { sort(value) { order = value; return this }, limit(value) { limit = value; return this }, skip(value) { skip = value; return this },
          project() { return this }, async *[Symbol.asyncIterator]() { yield* await this.toArray() }, async toArray() {
            return copy(state[name].filter((row) => matches(row, filter)).sort((a, b) => {
              for (const [key, direction] of Object.entries(order)) {
                if (read(a, key) < read(b, key)) return -direction
                if (read(a, key) > read(b, key)) return direction
              } return 0
            }).slice(skip, skip + limit))
          } }
      },
    }
  } }
  return { db, state }
}
