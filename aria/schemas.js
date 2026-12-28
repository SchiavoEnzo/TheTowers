import { z } from 'zod'
import { timelineMetadata } from './chronology.js'
import { id } from '../models/shared.js'

const text = (max) => z.string().trim().max(max)
const title = text(200).min(1)
const optionalId = id.nullable().default(null)
export const canonStates = ['CONFIRMED', 'PROPOSED', 'INFERRED', 'UNKNOWN', 'DISPUTED', 'DEPRECATED']
export const entityKinds = ['universe', 'world', 'kingdom', 'territory', 'location', 'character', 'species', 'faction', 'government', 'technology', 'magic-system', 'article', 'document', 'event', 'period', 'calendar', 'source', 'campaign-reference']
export const categories = ['Cosmologia', 'Geografia', 'História', 'Espécies e biologia', 'Flora e fauna', 'Povos e culturas', 'Religiões e mitologias', 'Política', 'Economia', 'Ciência', 'Magia', 'Magitecnologia', 'Idiomas', 'Organizações', 'Artefatos', 'Fenômenos naturais e sobrenaturais']
const reference = z.object({ kind: z.enum(['beings', 'agents', 'threats', 'campaigns', 'locals']), id }).strict().nullable().default(null)
export const entitySchema = z.object({ kind: z.enum(entityKinds), title, subtitle: text(300).default(''),
  summary: text(3000).default(''), aliases: z.array(title).max(30).default([]), category: text(100).default(''),
  parentId: optionalId, worldId: optionalId, coverId: optionalId, recordRef: reference,
  realAuthor: text(200).default(''), fictionalAuthor: text(200).default(''), institutionId: optionalId,
  fictionalCreationDate: text(300).default(''), fictionalDate: text(300).default(''), fictionalEndDate: text(300).default(''), perspective: z.enum(['objective', 'belief', 'testimony', 'interpretation']).default('objective'),
}).strict().superRefine((data, ctx) => {
  if (timelineMetadata(data).invalid) ctx.addIssue({ code: 'custom', path: [data.fictionalEndDate ? 'fictionalEndDate' : 'fictionalDate'], message: 'A data de fim deve ser igual ou posterior ao início.' })
})
const inline = z.object({ text: z.string().max(20000), marks: z.array(z.enum(['bold', 'italic', 'strike', 'code', 'underline'])).max(5).default([]), entityId: optionalId }).strict()
const blockId = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
const b = (type, fields) => z.object({ id: blockId, type: z.literal(type), ...fields }).strict()
export const blockSchema = z.discriminatedUnion('type', [
  b('heading', { text: title, level: z.number().int().min(1).max(3).default(2) }),
  b('paragraph', { content: z.array(inline).max(500) }),
  b('list', { ordered: z.boolean().default(false), items: z.array(text(3000)).min(1).max(100) }),
  b('image', { assetId: id, caption: text(1000).default('') }),
  b('gallery', { assetIds: z.array(id).min(1).max(12), caption: text(1000).default('') }),
  b('quote', { text: text(12000), attribution: text(300).default('') }),
  b('table', { columns: z.array(title).min(1).max(12), rows: z.array(z.array(text(3000)).max(12)).max(100) }),
  b('note', { text: text(12000) }), b('divider', {}),
  b('callout', { text: text(12000), tone: z.enum(['info', 'warning']).default('info') }),
  b('reference', { entityId: id }), b('timeline', { entityIds: z.array(id).max(30) }),
  b('map', { entityId: id }), b('details', { summary: title, text: text(20000) }),
  b('attachment', { assetId: id, title }),
])
export const chapterSchema = z.object({ entityId: id, title, order: z.number().int().min(0).max(10000).default(0),
  blocks: z.array(blockSchema).max(150) }).strict().superRefine(({ blocks }, ctx) => {
  if (new Set(blocks.map(({ id }) => id)).size !== blocks.length) ctx.addIssue({ code: 'custom', message: 'IDs de blocos repetidos.' })
  for (const block of blocks) if (block.type === 'table' && block.rows.some((row) => row.length !== block.columns.length))
    ctx.addIssue({ code: 'custom', message: 'As linhas da tabela devem corresponder às colunas.' })
})
export const factSchema = z.object({ entityId: id, title, statement: text(12000).min(1), status: z.enum(canonStates).default('PROPOSED'),
  perspective: z.enum(['objective', 'belief', 'testimony', 'interpretation']).default('objective'),
  knowledge: z.enum(['public', 'regional', 'individual', 'secret']).default('secret'),
  sourceIds: z.array(id).max(30).default([]), justification: text(3000).default('') }).strict()
export const relationSchema = z.object({ from: id, to: id, type: title, note: text(3000).default(''),
  fictionalPeriod: text(300).default(''), sourceIds: z.array(id).max(30).default([]) }).strict()
export const mediaSchema = z.object({ title, description: text(3000).default(''), caption: text(1000).default(''),
  alt: text(1000).min(1), author: text(200).default(''), origin: text(2000).default(''), category: text(100).default(''),
  status: z.enum(canonStates).default('UNKNOWN'), entityIds: z.array(id).max(50).default([]) }).strict()
export const schemas = { entities: entitySchema, chapters: chapterSchema, facts: factSchema, relations: relationSchema, media: mediaSchema }
export function parseResource(type, value) {
  if (Buffer.byteLength(JSON.stringify(value)) > 80 * 1024) throw Object.assign(new Error('Divida o conteúdo: cada unidade aceita até 80 KiB.'), { status: 413 })
  return schemas[type].parse(value)
}
export const editSchema = z.object({ data: z.unknown(), reason: text(1000).default('') }).strict()
export const publicationSchema = z.object({ reason: title, manifest: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict()
