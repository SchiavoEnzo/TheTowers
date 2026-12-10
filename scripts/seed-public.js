import { MongoClient } from 'mongodb'
import { publicSeedDocuments, seedPublicTemplates } from '../database/public-templates.seed.js'

if (process.argv.includes('--export')) {
  process.stdout.write(JSON.stringify(publicSeedDocuments))
} else if (process.argv.includes('--validate')) {
  const count = publicSeedDocuments.length
  if (new Set(publicSeedDocuments.map(({ _id }) => _id)).size !== count)
    throw new Error('A carga pública contém IDs repetidos.')
  console.log(`${count} modelos públicos válidos com IDs únicos.`)
} else {
  if (!process.env.MONGODB_URI || !process.env.MONGODB_DB) throw new Error('Configure MONGODB_URI e MONGODB_DB.')
  const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 })
  try {
    await client.connect()
    const db = client.db(process.env.MONGODB_DB)
    await db.collection('public').createIndex({ kind: 1, 'data.category': 1, _id: -1 })
    await seedPublicTemplates(db)
    console.log(`Catálogo público disponível: ${await db.collection('public').countDocuments({ _id: { $in: publicSeedDocuments.map(({ _id }) => _id) } })} modelos da carga pública.`)
  } finally { await client.close() }
}
