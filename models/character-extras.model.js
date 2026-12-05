import { z } from 'zod'
import { extras, obj, str } from './shared.js'
import { ritualEntry } from './ritual.model.js'
import { inventoryEntry } from './object.model.js'

const abilityOverrides = z.record(z.string().regex(/^(combatente|especialista|ocultista):[a-f0-9]{24}:\d{1,3}$/),
  obj({ name: str, description: str, extras, specialties: z.array(str).max(2).optional() }))
  .refine((entries) => Object.keys(entries).length <= 500, 'Use no máximo 500 personalizações de habilidades.')

export const characterExtras = extras.superRefine((value, context) => {
  const nex = value.dossier?.nex
  if (nex !== undefined && (typeof nex !== 'number' || !Number.isInteger(nex) || nex < 0 || nex > 100 || nex % 5 !== 0)) {
    context.addIssue({ code: 'custom', path: ['dossier', 'nex'],
      message: 'O NEX deve estar entre 0% e 100%, em passos de 5%.' })
  }
  for (const [key, schema] of [['rituals', z.array(ritualEntry).max(500)],
    ['inventory', z.array(inventoryEntry).max(500)], ['abilityOverrides', abilityOverrides]]) {
    const entries = value.dossier?.[key]
    if (entries === undefined) continue
    const parsed = schema.safeParse(entries)
    if (!parsed.success) for (const issue of parsed.error.issues) {
      context.addIssue({ ...issue, path: ['dossier', key, ...issue.path] })
    }
  }
})
