import { z } from 'zod'
import { obj, id } from './shared.js'
import { schemas } from './index.js'

export const templateKinds = ['homebrews', 'objects', 'money', 'threats']
export const publication = obj({ kind: z.enum(templateKinds), recordId: id })

export function templateData(kind, input) {
  const data = schemas[kind].parse(structuredClone(input))
  // Templates never carry links to the author's personal inventory or balances.
  if (kind === 'threats') {
    data.habilities['atained-objects'] = []
    data.habilities.money = []
    delete data.habilities['money-balances']
  }
  return data
}
