import { money, moneyAssignment, moneyTarget, moneyBalances } from '../models/money.model.js'
import { ids } from '../models/shared.js'
import { fail } from '../utils/errors.js'
import { checkRevision, revisionOf } from '../utils/revision.js'

export async function createCharacterMoneyType(db, user, character, id, creation, session) {
  const records = db.collection('records')
  const existing = await records.findOne({ _id: id }, { session })
  if (existing) {
    if (existing.kind !== 'money' || existing.owner !== user || existing.moneyCreatedFor !== character)
      fail(409, 'Já existe um registro com esse identificador.')
    return
  }
  let data = creation.data
  if (creation.source === 'public') {
    const template = await db.collection('public').findOne({ _id: creation.templateId, kind: 'money' }, { session })
    if (!template) fail(404, 'Modelo público de moeda indisponível.')
    data = money.parse(template.data)
  }
  await records.insertOne({ _id: id, kind: 'money', owner: user, data, moneyCreatedFor: character }, { session })
}

export async function changeCharacterMoney(db, user, typeId, input, remove = false, expectedRevision) {
  const change = (remove ? moneyTarget : moneyAssignment).parse(input)
  const records = db.collection('records')
  return db.client.withSession((session) => session.withTransaction(async () => {
    const filter = { _id: change.character, kind: change.kind, owner: user }
    const character = await records.findOne(filter, { session })
    if (!character) fail(404, 'Personagem indisponível')
    checkRevision(character, expectedRevision)
    if (change.creation) await createCharacterMoneyType(db, user, character._id, typeId, change.creation, session)
    // Writing the type also serializes assignments against deletion of that type.
    const type = await records.updateOne({ _id: typeId, kind: 'money', owner: user },
      { $inc: { refRevision: 1 } }, { session })
    if (!type.matchedCount) fail(404, 'Tipo de dinheiro indisponível')
    const previous = character.data.habilities
    const linked = ids.parse(remove ? previous.money.filter((key) => key !== typeId)
      : [...new Set([...previous.money, typeId])])
    const balances = { ...previous['money-balances'] }
    if (remove) delete balances[typeId]
    else balances[typeId] = change.amount
    moneyBalances.parse(balances)
    const revision = revisionOf(character) + 1
    await records.updateOne(filter, { $inc: { revision: 1 }, $set: {
      'data.habilities.money': linked, 'data.habilities.money-balances': balances,
    } }, { session })
    return { _id: character._id, revision, data: { ...character.data,
      habilities: { ...previous, money: linked, 'money-balances': balances } } }
  }))
}
