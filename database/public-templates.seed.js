import { ordemClassAbilities } from '../data/ordem-class-abilities.js'

export const publicSeedId = 'ordem-class-abilities-printed-23-34-v1'

export async function seedPublicTemplates(db) {
  const migrations = db.collection('migrations')
  if ((await migrations.findOne({ _id: publicSeedId }))?.completed) return
  await db.collection('public').bulkWrite(ordemClassAbilities.map((document) => ({
    updateOne: { filter: { _id: document._id }, update: { $setOnInsert: document }, upsert: true },
  })), { ordered: false })
  await migrations.updateOne({ _id: publicSeedId },
    { $set: { completed: true, count: ordemClassAbilities.length } }, { upsert: true })
}
