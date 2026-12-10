import { characterKinds, derivedResources, existenceLimit } from '../models/character-rules.js'

const migrationId = 'character-resource-limits-v1'
const exemptions = new WeakMap()
const attributes = 'data.atributes'
const existence = 'data.habilities.naturals.existance'

export function isCharacterRulesExempt(db, id) {
  return exemptions.get(db)?.has(id) === true
}

export async function migrateCharacterRules(db) {
  const migrations = db.collection('migrations')
  const records = db.collection('records')
  const key = { _id: migrationId }
  const characters = { kind: { $in: characterKinds } }
  let state = await migrations.findOne(key)
  if (!state) {
    const preserved = await records.find({ ...characters, 'data.caractheristics.name': /^\s*Prometheus\s*$/i },
      { projection: { _id: 1 } }).toArray()
    state = await migrations.findOneAndUpdate(key, { $setOnInsert: { exemptIds: preserved.map(({ _id }) => _id) } },
      { upsert: true, returnDocument: 'after' })
  }
  if (!state.completed) {
    const fields = Object.fromEntries(Object.entries(derivedResources).flatMap(([resource, [base, factor]]) => {
      const baseValue = { $ifNull: [`$${attributes}.${base}`, 0] }
      const maximum = { $multiply: [baseValue, factor] }
      const limit = Number.MAX_VALUE / factor
      const canCalculate = { $and: [{ $isNumber: baseValue }, { $gte: [baseValue, -limit] }, { $lte: [baseValue, limit] }] }
      const currentField = `${attributes}.current-${resource}`
      const oldMaximum = `$${attributes}.${resource}`
      const oldCurrent = resource === 'dp'
        ? [`$${currentField}`, '$data.habilities.extras.dossier.determination', '$data.habilities.extras.dossier.maxDetermination', oldMaximum]
        : [`$${currentField}`, oldMaximum]
      const current = { $min: [maximum, { $ifNull: [...oldCurrent, maximum] }] }
      return [[`${attributes}.${resource}`, { $cond: [canCalculate, maximum, oldMaximum] }],
        [currentField, { $cond: [canCalculate, current, `$${currentField}`] }]]
    }))
    fields[existence] = { $cond: [{ $isNumber: `$${existence}` }, { $min: [`$${existence}`, existenceLimit] }, `$${existence}`] }
    fields.revision = { $add: [{ $ifNull: ['$revision', 0] }, 1] }
    // MongoDB changes only the affected fields and evaluates each formula against the same sheet.
    const result = await records.updateMany({ ...characters, _id: { $nin: state.exemptIds },
      [attributes]: { $type: 'object' } }, [{ $set: fields }])
    await migrations.updateOne(key, { $set: { completed: true } })
    console.info(`Migração de fichas concluída. Atualizadas: ${result.modifiedCount}. Preservadas por exceção: ${state.exemptIds.length}.`)
  }
  exemptions.set(db, new Set(state.exemptIds))
}
