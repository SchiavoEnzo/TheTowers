import { ordemClassAbilities } from '../data/ordem-class-abilities.js'
import { ordemParanormalPowers, ordemRitualReferences } from '../data/ordem-paranormal-powers.js'
import { ordemRituals } from '../data/ordem-rituals.js'

export const publicSeedId = 'ordem-class-abilities-printed-23-34-v1'
export const paranormalSeedId = 'ordem-paranormal-printed-114-143-v1'

const batches = [
  [publicSeedId, ordemClassAbilities],
  [paranormalSeedId, [...ordemRituals, ...ordemParanormalPowers, ...ordemRitualReferences]],
]
export const publicSeedDocuments = batches.flatMap(([, documents]) => documents)

export async function seedPublicTemplates(db) {
  const migrations = db.collection('migrations')
  for (const [id, documents] of batches) {
    if ((await migrations.findOne({ _id: id }))?.completed) continue
    await db.collection('public').bulkWrite(documents.map((document) => ({
      updateOne: { filter: { _id: document._id }, update: { $setOnInsert: document }, upsert: true },
    })), { ordered: false })
    await migrations.updateOne({ _id: id },
      { $set: { completed: true, count: documents.length } }, { upsert: true })
  }
}
