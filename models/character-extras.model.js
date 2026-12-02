import { z } from 'zod'
import { extras } from './shared.js'
import { ritualEntry } from './ritual.model.js'
import { inventoryEntry } from './object.model.js'

export const characterExtras = extras.superRefine((value, context) => {
  for (const [key, schema] of [['rituals', ritualEntry], ['inventory', inventoryEntry]]) {
    const entries = value.dossier?.[key]
    if (entries === undefined) continue
    const parsed = z.array(schema).max(500).safeParse(entries)
    if (!parsed.success) for (const issue of parsed.error.issues) {
      context.addIssue({ ...issue, path: ['dossier', key, ...issue.path] })
    }
  }
})
