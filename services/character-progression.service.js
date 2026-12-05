import { z } from 'zod'
import { ordemClassAbilities } from '../data/ordem-class-abilities.js'
import { derivedResources } from '../models/character-rules.js'
import { id, obj } from '../models/shared.js'
import { fail } from '../utils/errors.js'
import { agentClassCatalog } from './agent-class.service.js'

const classes = [
  { id: 'combatente', name: 'Combatente' },
  { id: 'especialista', name: 'Especialista' },
  { id: 'ocultista', name: 'Ocultista' },
]
const powerMilestones = [15, 30, 45, 60, 75, 90]
const requiredNex = (nex) => Math.ceil(nex / 5) * 5
export const progressionAbilities = ordemClassAbilities.map(({ _id, data, source }) => ({
  id: _id, name: data.name, description: data.desc, rules: data.extras.rules, source,
}))
export const agentProgressionCatalog = { classes, abilities: progressionAbilities, powerMilestones,
  rates: { lifePerLevel: 2, defensePerLevel: 1, lifePerNexStep: 4, sanityPerNexStep: 3, nexStep: 5 } }

const selectionSchema = obj({
  classId: z.enum(classes.map(({ id }) => id)),
  track: z.string().trim().max(100).nullable().optional(),
  powers: z.array(obj({ nex: z.union([z.literal(50), z.number().refine((nex) => powerMilestones.includes(nex))]),
    templateId: id, choice: z.string().trim().max(8192).optional() })).max(7).default([]),
})

export function predefinedClass(data) {
  if (data.habilities.extras.dossier?.classPreset === null) return null
  return classes.find(({ name }) => name.toLocaleLowerCase('pt-BR') === data.class?.trim().toLocaleLowerCase('pt-BR'))?.id ?? null
}

function synchronizeAbilities(data, previous) {
  const dossier = data.habilities.extras.dossier ?? {}
  const classId = predefinedClass(data)
  const previousClass = previous && predefinedClass(previous)
  const entries = Array.isArray(dossier.abilities) ? dossier.abilities : []
  const oldEntries = Array.isArray(previous?.habilities.extras.dossier?.abilities) ? previous.habilities.extras.dossier.abilities : []
  const baseNames = new Set(progressionAbilities.filter(({ rules }) => rules.type === 'class' && rules.minNex === 5 &&
    (rules.classes.includes(classId) || rules.classes.includes(previousClass))).map(({ name }) => name))
  const legacyBases = agentClassCatalog.classes.filter(({ id }) => id === classId || id === previousClass).flatMap(({ abilities }) => abilities)
  const manual = entries.filter((entry) => !entry?.progression && (entry?.category === 'ability' || entry?.origin || !baseNames.has(entry?.name) ||
    !legacyBases.some(({ name, description }) => name === entry.name && description === entry.description)))
  if (!classId) {
    if (entries.some((entry) => entry?.progression) || manual.length !== entries.length)
      data.habilities.extras.dossier = { ...dossier, abilities: manual }
    return data
  }

  const nex = dossier.nex ?? 0
  const submitted = dossier.classProgression
  // A different class starts with its own choices; dormant choices survive a NEX decrease.
  const selection = submitted?.classId === classId ? selectionSchema.parse(submitted)
    : { classId, track: null, powers: [] }
  const available = progressionAbilities.filter(({ rules }) => rules.classes.includes(classId))
  const tracks = new Set(available.filter(({ rules }) => rules.type === 'track').map(({ rules }) => rules.track))
  if (selection.track && !tracks.has(selection.track)) fail(422, 'Escolha uma trilha da classe do personagem.')
  if (new Set(selection.powers.map(({ nex }) => nex)).size !== selection.powers.length)
    fail(422, 'Escolha apenas um poder em cada marco de NEX.')

  const managed = []
  function add(template, slotNex, choice) {
    const old = [...entries, ...oldEntries].find((entry) => entry?.progression
      ? entry.progression.templateId === template.id && entry.progression.nex === slotNex
      : entry?.name === template.name && !entry.origin && entry.category !== 'ability')
    const override = dossier.abilityOverrides?.[`${classId}:${template.id}:${slotNex}`]
    managed.push({ name: template.name,
      description: template.description + (choice ? ` Escolha: ${choice}.` : '') +
        (template.rules.prerequisites ? ` Pré-requisitos: ${template.rules.prerequisites}.` : ''),
      ...(template.name === 'Perito' && Array.isArray(old?.specialties) ? { specialties: old.specialties } : {}),
      ...(override ? { ...override, category: 'ability' } : {}),
      progression: { classId, templateId: template.id, nex: slotNex },
    })
  }
  for (const template of available) {
    if (requiredNex(template.rules.minNex) > nex) continue
    if (['class', 'progression'].includes(template.rules.type)) add(template, requiredNex(template.rules.minNex))
    if (template.rules.type === 'track' && template.rules.track === selection.track) add(template, requiredNex(template.rules.minNex))
  }
  const chosen = new Set()
  for (const selected of [...selection.powers].sort((a, b) => a.nex - b.nex)) {
    const template = available.find(({ id }) => id === selected.templateId)
    const isOtherTrack = template?.rules.type === 'track' && template.rules.minNex === 10 && template.rules.track !== selection.track
    if (!template || !(template.rules.type === 'power' || selected.nex === 50 && isOtherTrack) ||
        requiredNex(template.rules.minNex) > selected.nex)
      fail(422, 'Poder incompatível com a classe, a trilha ou o marco de NEX escolhido.')
    if (selected.nex > nex) continue
    if (chosen.has(template.id) && !template.rules.repeatable)
      fail(422, 'Este poder não pode ser escolhido mais de uma vez.')
    if (template.rules.choices && !selected.choice) fail(422, `Informe a escolha de ${template.name}: ${template.rules.choices}.`)
    chosen.add(template.id)
    add(template, selected.nex, selected.choice)
  }
  const originEntries = manual.filter((entry) => entry?.origin)
  const otherEntries = manual.filter((entry) => !entry?.origin)
  data.habilities.extras.dossier = { ...dossier, classProgression: selection,
    abilities: [...originEntries, ...managed, ...otherEntries] }
  return data
}

export function applyCharacterProgression(parsed, previous, submittedAttributes = parsed.atributes, { agent = false } = {}) {
  const data = structuredClone(parsed)
  const attributes = data.atributes
  const submitted = { ...submittedAttributes }
  const nex = data.habilities.extras.dossier?.nex ?? 0
  if (previous) {
    const previousNex = requiredNex(previous.habilities.extras.dossier?.nex ?? 0)
    const levelDelta = attributes.level - previous.atributes.level
    const nexSteps = (nex - previousNex) / 5
    const deltas = { pv: 2 * levelDelta + 4 * nexSteps, defense: levelDelta, sanity: 3 * nexSteps }
    for (const [key, delta] of Object.entries(deltas)) {
      if (delta === 0) continue
      attributes[key] += delta
      attributes[`current-${key}`] = Math.min(attributes[key], attributes[`current-${key}`] + delta)
    }
    for (const [key, [base, factor]] of Object.entries(derivedResources)) {
      const delta = deltas[base] * factor
      attributes[key] += delta
      attributes[`current-${key}`] += delta
      if (submitted[`current-${key}`] !== undefined) submitted[`current-${key}`] += delta
    }
    if (Object.values(attributes).some((value) => typeof value === 'number' && !Number.isFinite(value)))
      fail(422, 'Os recursos da progressão excedem o intervalo numérico permitido.')
  }
  if (data.habilities.extras.dossier) delete data.habilities.extras.dossier.futureNotes
  return { data: agent ? synchronizeAbilities(data, previous) : data, submittedAttributes: submitted }
}
