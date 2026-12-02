import { z } from 'zod'
import { agents } from '../models/agent.model.js'
import { obj, skillNames } from '../models/shared.js'
import { fail } from '../utils/errors.js'

// Ordem Paranormal RPG v1.4, pp. 22–33 e 40–41.
const skillKeys = [...skillNames.split(' ').filter((key) => key !== 'misticism'), 'investigation']
const classes = [
  {
    id: 'combatente', name: 'Combatente', skillChoices: 1,
    skillGroups: [['fight', 'acuracy'], ['fortitude', 'reflex']],
    abilities: [{ name: 'Ataque Especial', description: 'Ao atacar, gaste 2 PE para somar +5 ao teste de ataque ou ao dano.' }],
  },
  {
    id: 'especialista', name: 'Especialista', skillChoices: 7, skillGroups: [],
    specialty: { count: 2, excludedSkills: ['fight', 'acuracy'] },
    abilities: [
      { name: 'Eclético', description: 'Gaste 2 PE em um teste de perícia para obter os benefícios do treinamento nela.' },
      { name: 'Perito', description: 'Gaste 2 PE para somar 1d6 a um teste de uma das suas duas perícias de especialidade.' },
    ],
  },
  {
    id: 'ocultista', name: 'Ocultista', skillChoices: 3,
    skillGroups: [['ocultism'], ['force']],
    abilities: [{ name: 'Escolhido pelo Outro Lado', description: 'Você pode conjurar rituais de 1º círculo e começa com três deles. Ao avançar de NEX, aprende um ritual de um círculo que pode conjurar. Esses rituais ficam fora do limite de rituais conhecidos.' }],
  },
]

export const agentClassCatalog = { classes, skillKeys }

const skill = z.enum(skillKeys)
const agentWithClassSelection = agents.extend({
  classSelection: obj({
    id: z.enum(classes.map(({ id }) => id)),
    groupSkills: z.array(skill).max(2),
    additionalSkills: z.array(skill).max(10),
    specialties: z.array(skill).max(2).default([]),
  }),
})

export function prepareNewAgent(input) {
  if (!Object.hasOwn(input ?? {}, 'classSelection')) return agents.parse(input)

  const { classSelection, ...data } = agentWithClassSelection.parse(input)
  const { groupSkills, additionalSkills, specialties } = classSelection
  const preset = classes.find(({ id }) => id === classSelection.id)
  const intellect = data.habilities.main.intelect
  if (!Number.isInteger(intellect) || intellect < 0 || intellect > 3)
    fail(422, 'O Intelecto inicial deve ser um número inteiro entre 0 e 3.')

  if (groupSkills.length !== preset.skillGroups.length ||
      !preset.skillGroups.every((group, index) => group.includes(groupSkills[index])))
    fail(422, 'Escolha uma perícia de cada grupo da classe.')

  const trained = new Set([...groupSkills, ...additionalSkills])
  const choiceCount = preset.skillChoices + intellect
  if (additionalSkills.length !== choiceCount || trained.size !== groupSkills.length + choiceCount)
    fail(422, `Escolha ${choiceCount} perícias adicionais distintas das perícias de classe.`)

  const { count, excludedSkills } = preset.specialty ?? { count: 0, excludedSkills: [] }
  if (specialties.length !== count || new Set(specialties).size !== count ||
      specialties.some((key) => !trained.has(key) || excludedSkills.includes(key)))
    fail(422, 'Escolha as especialidades entre as perícias treinadas elegíveis da classe.')

  const { habilities } = data
  const dossier = habilities.extras.dossier ?? {}
  const skills = { ...dossier.skills }
  for (const key of trained) {
    const total = habilities.lasts[key] ?? 0
    const oldTraining = Number.isFinite(skills[key]?.training) ? skills[key].training : total
    const training = Math.max(oldTraining, 5)
    const other = total - oldTraining
    if (!Number.isFinite(training + other)) fail(422, 'Bônus de perícia inválido.')
    habilities.lasts[key] = training + other
    skills[key] = { training, other }
  }
  const abilities = preset.abilities.map((ability) =>
    ability.name === 'Perito' ? { ...ability, specialties } : ability,
  )
  habilities.extras = {
    ...habilities.extras,
    dossier: {
      ...dossier, skills, nex: dossier.nex ?? 5,
      abilities: [...abilities, ...(Array.isArray(dossier.abilities) ? dossier.abilities : [])],
    },
  }
  return { ...data, class: preset.name }
}
