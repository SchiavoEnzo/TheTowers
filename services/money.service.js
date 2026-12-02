import { moneyAssignment, moneyTarget, moneyBalances } from '../models/money.model.js'
import { ids } from '../models/shared.js'
import { fail } from '../utils/errors.js'

export async function changeCharacterMoney(db, user, typeId, input, remove = false) {
  const change = (remove ? moneyTarget : moneyAssignment).parse(input)
  const records = db.collection('records')
  return db.client.withSession((session) => session.withTransaction(async () => {
    // Writing the type also serializes assignments against deletion of that type.
    const type = await records.updateOne({ _id: typeId, kind: 'money', owner: user },
      { $inc: { refRevision: 1 } }, { session })
    if (!type.matchedCount) fail(404, 'Tipo de dinheiro indisponível')
    const filter = { _id: change.character, kind: change.kind, owner: user }
    const character = await records.findOne(filter, { session })
    if (!character) fail(404, 'Personagem indisponível')
    const previous = character.data.habilities
    const linked = ids.parse(remove ? previous.money.filter((key) => key !== typeId)
      : [...new Set([...previous.money, typeId])])
    const balances = { ...previous['money-balances'] }
    if (remove) delete balances[typeId]
    else balances[typeId] = change.amount
    moneyBalances.parse(balances)
    await records.updateOne(filter, { $set: {
      'data.habilities.money': linked, 'data.habilities.money-balances': balances,
    } }, { session })
    return { _id: character._id, data: { ...character.data,
      habilities: { ...previous, money: linked, 'money-balances': balances } } }
  }))
}
