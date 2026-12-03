import { z } from 'zod'
import { extras } from './shared.js'
import { ritualEntry } from './ritual.model.js'
import { inventoryEntry } from './object.model.js'

export const characterExtras = extras.superRefine((value, context) => {
  const nex = value.dossier?.nex
  if (nex !== undefined && (typeof nex !== 'number' || !Number.isInteger(nex) || nex < 0 || nex > 100 || nex % 5 !== 0)) {
    context.addIssue({ code: 'custom', path: ['dossier', 'nex'],
      message: 'O NEX deve estar entre 0% e 100%, em passos de 5%.' })
  }
  for (const [key, schema] of [['rituals', ritualEntry], ['inventory', inventoryEntry]]) {
    const entries = value.dossier?.[key]
    if (entries === undefined) continue
    const parsed = z.array(schema).max(500).safeParse(entries)
    if (!parsed.success) for (const issue of parsed.error.issues) {
      context.addIssue({ ...issue, path: ['dossier', key, ...issue.path] })
    }
  }
})
