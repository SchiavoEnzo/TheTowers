import { z } from 'zod'
import { obj, identity, str, num, optional } from './shared.js'

const objectDetails = obj({
  caractheristics: obj({ ...identity, desc: str }),
  atributes: obj({
    level: num.optional(),
    dp: num.optional(),
    sanity: num.optional(),
    pv: num.optional(),
    status: str,
    damage: obj({
      physical: num.optional(),
      mental: num.optional(),
      ethereal: num.optional(),
      type: optional,
      desc: optional,
    }).optional(),
    benefits: obj({ desc: str, status: str }),
  }),
})

const carryingFields = {
  category: z.enum(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']),
  weight: num.nonnegative(),
}
export const objects = objectDetails.extend(carryingFields)
export const storedObjects = objects.partial({ category: true, weight: true })

// Legacy inventory notes remain readable; structured entries use the object contract.
export const inventoryEntry = z.object({ name: str, description: z.string().max(8192).optional() })
  .passthrough().superRefine((entry, context) => {
    if (entry.caractheristics === undefined && entry.atributes === undefined &&
        entry.category === undefined && entry.weight === undefined) return
    const parsed = storedObjects.safeParse({ caractheristics: entry.caractheristics, atributes: entry.atributes,
      category: entry.category, weight: entry.weight })
    if (!parsed.success) for (const issue of parsed.error.issues) context.addIssue(issue)
    if (entry.caractheristics?.name !== entry.name) context.addIssue({
      code: 'custom', path: ['name'], message: 'O nome deve corresponder ao nome do objeto.',
    })
    if (entry.description !== undefined && entry.caractheristics?.desc !== entry.description) context.addIssue({
      code: 'custom', path: ['description'], message: 'A descrição deve corresponder à descrição do objeto.',
    })
  })
