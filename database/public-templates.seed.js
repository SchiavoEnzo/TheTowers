import { ordemClassAbilities } from '../data/ordem-class-abilities.js'
import { ordemParanormalPowers, ordemRitualReferences } from '../data/ordem-paranormal-powers.js'
import { ordemRituals } from '../data/ordem-rituals.js'
import { baseWeapons, originalBaseWeapons } from '../data/base-weapons.js'

export const publicSeedId = 'ordem-class-abilities-printed-23-34-v1'
export const paranormalSeedId = 'ordem-paranormal-printed-114-143-v1'
export const weaponSeedId = 'as-torres-base-weapons-v1'
export const weaponTableSeedId = 'as-torres-base-weapons-table-3-3-v2'

const batches = [
  [publicSeedId, ordemClassAbilities],
  [paranormalSeedId, [...ordemRituals, ...ordemParanormalPowers, ...ordemRitualReferences]],
  [weaponSeedId, originalBaseWeapons],
  [weaponTableSeedId, baseWeapons, true],
]
export const publicSeedDocuments = [...new Map(batches.flatMap(([, documents]) => documents)
  .map((document) => [document._id, document])).values()]

export async function seedPublicTemplates(db) {
  const migrations = db.collection('migrations')
  for (const [id, documents, reviseWeapons] of batches) {
    if ((await migrations.findOne({ _id: id }))?.completed) continue
    await db.collection('public').bulkWrite(documents.map((document) => ({
      updateOne: {
        filter: { _id: document._id, ...(reviseWeapons ? { 'source.catalog': 'base-weapons-v1' } : {}) },
        update: reviseWeapons ? { $set: { kind: document.kind, data: document.data, source: document.source } }
          : { $setOnInsert: document },
        upsert: true,
      },
    })), { ordered: false })
    await migrations.updateOne({ _id: id },
      { $set: { completed: true, count: documents.length } }, { upsert: true })
  }
}
