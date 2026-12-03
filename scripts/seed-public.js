import { MongoClient } from 'mongodb'
import { ordemClassAbilities } from '../data/ordem-class-abilities.js'
import { seedPublicTemplates } from '../database/public-templates.seed.js'

if (process.argv.includes('--export')) {
  process.stdout.write(JSON.stringify(ordemClassAbilities))
} else if (process.argv.includes('--validate')) {
  console.log(`${ordemClassAbilities.length} habilidades públicas válidas, com IDs únicos: ${new Set(ordemClassAbilities.map(({ _id }) => _id)).size}.`)
} else {
  if (!process.env.MONGODB_URI || !process.env.MONGODB_DB) throw new Error('Configure MONGODB_URI e MONGODB_DB.')
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 })
  try {
    await client.connect()
    const db = client.db(process.env.MONGODB_DB)
    await db.collection('public').createIndex({ kind: 1, 'data.category': 1, _id: -1 })
    await seedPublicTemplates(db)
    console.log(`Catálogo público disponível: ${await db.collection('public').countDocuments({ _id: { $in: ordemClassAbilities.map(({ _id }) => _id) } })} habilidades.`)
  } finally { await client.close() }
}
