import { readFile, writeFile } from 'node:fs/promises'
import { MongoClient } from 'mongodb'
import { ARIA_ADMIN_ID } from '../aria/policy.js'
import { planDateMigration, applyDateMigration } from '../aria/date-migration.js'

const [action, filename] = process.argv.slice(2)
if (!['--plan', '--apply'].includes(action) || !filename) throw new Error('Use --plan arquivo.json ou --apply arquivo.json. O plano não altera os dados.')
if (!process.env.MONGODB_URI || !process.env.MONGODB_DB) throw new Error('Configure o ambiente MongoDB do backend.')
const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, maxPoolSize: 5 })
try {
  await client.connect()
  const db = client.db(process.env.MONGODB_DB)
  const result = action === '--plan' ? await planDateMigration(db, ARIA_ADMIN_ID)
    : await applyDateMigration(db, ARIA_ADMIN_ID, JSON.parse(await readFile(filename, 'utf8')))
  const destination = action === '--plan' ? filename : filename + '.result.json'
  await writeFile(destination, JSON.stringify(result, null, 2) + '\n', { mode: 0o600 })
  console.log(JSON.stringify(action === '--plan' ? { planned: result.changes.length, unchanged: result.unchanged, review: result.review.length, report: destination }
    : { updated: result.updated.length, alreadyApplied: result.alreadyApplied.length, conflicts: result.conflicts.length, indexed: result.indexed, report: destination }))
  if (result.conflicts?.length || result.indexed?.conflicts) process.exitCode = 1
} catch (error) {
  console.error('Migração de datas interrompida:', error.name)
  process.exitCode = 1
} finally { await client.close() }
