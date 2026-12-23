import { z } from 'zod'
import { id } from '../models/shared.js'

const text = (max) => z.string().trim().min(1).max(max)
export const requestId = z.string().regex(/^[a-zA-Z0-9_-]{16,80}$/)
export const settingsSchema = z.object({
  mode: z.enum(['solo', 'sync', 'async']).default('solo'),
  maxPlayers: z.number().int().min(1).max(7).default(7),
  roundSeconds: z.number().int().min(60).max(604800).default(86400),
  absentPolicy: z.enum(['wait', 'skip']).default('wait'),
  setting: text(2000), style: text(500).default('Mistério e aventura, em português.'),
  canon: z.string().trim().max(12000).default(''),
  difficulty: z.number().int().min(1).max(5).default(2),
  tier: z.enum(['economy', 'standard', 'advanced']).default('economy'),
  monthlyBudgetUsd: z.number().min(0).max(100).default(3),
}).strict().refine((v) => v.mode !== 'solo' || v.maxPlayers === 1, 'Modo individual exige exatamente uma vaga.')
export const createSchema = z.object({ name: text(120), description: text(2000), agent: id,
  requestId, settings: settingsSchema }).strict()
export const actionSchema = z.object({ requestId, round: z.number().int().min(1), version: z.number().int().nonnegative(),
  text: text(1200), kind: z.enum(['narrative', 'check', 'attack', 'defend', 'item', 'ability', 'rest']).default('narrative'),
  target: z.string().max(80).default(''), skill: z.string().max(40).default(''),
}).strict()
export const commandSchema = z.object({ requestId, version: z.number().int().nonnegative(),
  command: z.enum(['pause', 'resume', 'restore', 'reveal', 'reward', 'recover', 'next-arc']),
  snapshot: id.optional(), target: z.string().max(80).optional(), text: text(2000).optional(),
}).strict()
export const resolveSchema = z.object({ requestId, version: z.number().int().nonnegative() }).strict()
export const chatSchema = z.object({ requestId, text: text(1200) }).strict()
export const manualUsageSchema = z.object({ fiveHourPercent: z.number().min(0).max(100),
  weekPercent: z.number().min(0).max(100), note: z.string().max(500).default('') }).strict()

const short = z.string().max(500)
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
// All properties are required; no defaults/optional/unknown keys in model output.
export const narrativeSchema = z.object({
  narration: text(6000),
  npcDialogues: z.array(z.object({ npcId: key, name: text(100), text: text(800) }).strict()).max(8),
  proposedStateChanges: z.array(z.object({ kind: z.enum(['location', 'objective', 'note']), text: text(500) }).strict()).max(6),
  requiredChecks: z.array(z.object({ agent: id, skill: text(40), reason: text(300) }).strict()).max(7),
  combatEvents: z.array(z.object({ npcId: key, name: text(100), hostile: z.boolean(), description: short }).strict()).max(5),
  relationshipUpdates: z.array(z.object({ npcId: key, agent: id,
    attitude: z.enum(['neutral', 'friendly', 'hostile']), note: short }).strict()).max(7),
  questUpdates: z.array(z.object({ id: key, title: text(160), description: short,
    status: z.enum(['active', 'completed', 'failed']) }).strict()).max(5),
  memoryUpdates: z.array(z.object({ text: text(600), layer: z.enum(['session', 'permanent', 'private']),
    recipients: z.array(id).max(7) }).strict()).max(6),
  privateEvents: z.array(z.object({ text: text(1000), recipients: z.array(id).min(1).max(7) }).strict()).max(7),
  nextActions: z.array(text(200)).max(5), roundStatus: z.enum(['continue', 'chapter_end']),
}).strict()

export function validateNarrative(input, session) {
  const output = narrativeSchema.parse(input)
  const players = new Set(session.characters.map(({ user }) => user))
  for (const entry of [...output.privateEvents, ...output.memoryUpdates]) {
    if (entry.recipients.some((recipient) => !players.has(recipient)))
      throw new Error('Destinatário privado fora da campanha.')
    if (entry.layer === 'private' && !entry.recipients.length) throw new Error('Memória privada sem destinatário.')
    if (entry.layer && entry.layer !== 'private' && entry.recipients.length) throw new Error('Memória pública com destinatários privados.')
  }
  for (const check of output.requiredChecks) {
    const character = session.characters.find(({ agent }) => agent === check.agent)
    if (!character || ![character.skills, character.attributes, character.naturals]
      .some((values) => Object.hasOwn(values ?? {}, check.skill))) throw new Error('Teste de habilidade inválido.')
  }
  for (const relationship of output.relationshipUpdates) {
    if (!session.characters.some(({ agent }) => agent === relationship.agent)) throw new Error('Relação com agente fora da campanha.')
  }
  return output
}
