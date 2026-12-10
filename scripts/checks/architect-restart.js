import assert from 'node:assert/strict'
import { MongoClient } from 'mongodb'
import { campaignView } from '../../architect/service.js'
import { architectCollections } from '../../architect/indexes.js'

// A fresh Node process reads the same isolated campaign after the parent has
// committed a round. No cached in-process state or AI generation is involved.
const name = process.env.ARCHITECT_TEST_RECORDS_COLLECTION
assert.match(name ?? '', /^drivercheck_[a-f0-9]{32}_records$/)
const prefix = name.slice(0, -'records'.length), allowed = new Set(['records', ...architectCollections])
const client = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 2, serverSelectionTimeoutMS: 10000 })
try {
  await client.connect()
  const target = client.db(process.env.MONGODB_DB)
  const db = { client, collection(name) { assert.ok(allowed.has(name)); return target.collection(prefix + name) } }
  const view = await campaignView(db, process.env.ARCHITECT_TEST_USER, process.env.ARCHITECT_TEST_CAMPAIGN)
  assert.equal(view.round.number, 2)
  assert.equal(view.world.npcs[0].name, 'Viajante')
  assert.ok(view.events.some(({ type }) => type === 'narration'))
  console.log('cold-process campaign recovery: ok')
} finally { await client.close() }
