import { obj, identity, str, optional, num, numbers, skillNames, ids } from './shared.js'
import { characterExtras } from './character-extras.model.js'
import { moneyBalances } from './money.model.js'
import { superAffinity, superPoints } from './super-ability.model.js'

const currentAttributes = ['pv', 'dp', 'shield', 'defense', 'sanity', 'ammo']

export const being = obj({
  space: num.nonnegative().optional(),
  caractheristics: obj({ ...identity, 'player-name': str, wishes: optional }),
  atributes: obj({
    ...numbers('level dp sanity pv shield ammo'),
    level: num.int().min(1).max(Number.MAX_SAFE_INTEGER),
    defense: num.default(0),
    pary: num.optional(),
    dodge: num.optional(),
    'promone-field': superPoints.optional(),
    'promone-capacity': superPoints.optional(),
    ...Object.fromEntries(
      currentAttributes.map((name) => [`current-${name}`, num.optional()]),
    ),
  }).transform((attributes) => {
    for (const name of currentAttributes) {
      attributes[`current-${name}`] ??= attributes[name]
    }
    return attributes
  }),
  habilities: obj({
    naturals: obj({ ...numbers('inteligence wisdom existance'), inteligence: superPoints, wisdom: superPoints }),
    'super-ability-affinity': superAffinity.optional(),
    main: obj(numbers('intelect strengh agility charisma willing')),
    lasts: obj({ ...numbers(skillNames), investigation: num.optional() }),
    'atained-objects': ids.default([]),
    money: ids.default([]),
    'money-balances': moneyBalances.optional(),
    extras: characterExtras,
  }).superRefine((habilities, context) => {
    for (const key of Object.keys(habilities['money-balances'] || {})) {
      if (!habilities.money.includes(key)) context.addIssue({
        code: 'custom', path: ['money-balances', key],
        message: 'Vincule o tipo de dinheiro à ficha antes de definir sua quantidade.',
      })
    }
  }),
})

