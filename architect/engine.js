import { randomInt } from 'node:crypto'
import { fail } from '../utils/errors.js'
import { rollD20 } from '../utils/dice.js'

const bounded = (value, minimum, maximum, fallback = minimum) => Number.isFinite(value)
  ? Math.max(minimum, Math.min(maximum, value)) : fallback
export function characterFromAgent(record, objects = []) {
  const data = record.data, a = data.atributes, dossier = data.habilities.extras?.dossier ?? {}
  const inventory = [...(dossier.inventory ?? []).map((item, index) => ({ id: `entry-${index}`,
    name: String(item.caractheristics?.name ?? item.name ?? 'Objeto').slice(0, 120), quantity: 1 })),
  ...objects.map((item) => ({ id: item._id, name: item.data.caractheristics.name, quantity: 1 }))].slice(0, 100)
  return { agent: record._id, user: record.owner, name: data.caractheristics.name,
    class: data.class || '', traits: String(data.caractheristics.personality ?? '').slice(0, 300),
    goals: String(data.caractheristics.wishes ?? '').slice(0, 300),
    maxHp: bounded(a.pv, 1, 100000), hp: bounded(a['current-pv'] ?? a.pv, 0, bounded(a.pv, 1, 100000)),
    maxEnergy: bounded(a.dp, 0, 100000), energy: bounded(a['current-dp'] ?? a.dp, 0, bounded(a.dp, 0, 100000)),
    defense: bounded(a.defense, 0, 10000), armor: bounded(a['current-shield'] ?? a.shield, 0, 10000),
    level: bounded(a.level, 1, 10000), xp: 0, inventory,
    skills: Object.fromEntries(Object.entries(data.habilities.lasts).map(([key, value]) => [key, bounded(value, -1000, 1000, 0)])),
    attributes: structuredClone(data.habilities.main), naturals: structuredClone(data.habilities.naturals),
    abilities: (dossier.abilities ?? []).slice(0, 100).map(({ name, description }, index) =>
      ({ id: `ability-${index}`, name: String(name).slice(0, 100), description: String(description ?? '').slice(0, 300) })),
    effects: [],
  }
}
export function initialWorld() {
  return { chapter: 1, arc: 1, clock: 0, location: '', objective: '', npcs: [], quests: [], locations: [], relationships: [], pendingChecks: [],
    sessionMemory: '', permanentMemory: [], nextActions: [] }
}
export function validatePlayerAction(character, action, world) {
  if (!character) fail(403, 'Selecione seu agente na campanha.')
  if (character.hp <= 0 && !['narrative', 'defend', 'rest'].includes(action.kind)) fail(422, 'Seu agente está incapacitado.')
  if (action.kind === 'rest' && world.npcs.some(({ hostile, hp }) => hostile && hp > 0)) fail(422, 'Resolva o confronto antes de descansar.')
  if (['check', 'attack', 'ability'].includes(action.kind) &&
    !Object.hasOwn(character.skills, action.skill) &&
    !(action.kind === 'check' && (Object.hasOwn(character.attributes ?? {}, action.skill) || Object.hasOwn(character.naturals ?? {}, action.skill))))
    fail(422, 'Selecione uma perícia válida do seu agente.')
  if (action.kind === 'attack' && !world.npcs.some((npc) => npc.id === action.target && npc.hp > 0))
    fail(422, 'Selecione um NPC ativo da campanha.')
  if (action.kind === 'item' && !character.inventory.some((item) => item.id === action.target && item.quantity > 0))
    fail(422, 'Objeto indisponível no inventário da campanha.')
  if (action.kind === 'ability' && (!character.abilities.some(({ id }) => id === action.target) || character.energy < 1))
    fail(422, 'Habilidade indisponível ou energia insuficiente.')
  if (action.kind === 'attack' && !['fight', 'acuracy'].includes(action.skill)) fail(422, 'Ataques exigem Luta ou Pontaria.')
  const pending = world.pendingChecks.find(({ agent }) => agent === character.agent)
  if (pending && action.kind === 'check' && pending.skill !== action.skill) fail(422, 'Responda ao teste pendente com a perícia indicada.')
}
function check(character, skill, difficulty, die) {
  const pool = Object.hasOwn(character.attributes ?? {}, skill)
  const value = pool ? character.attributes[skill] : Object.hasOwn(character.naturals ?? {}, skill)
    ? character.naturals[skill] : character.skills[skill] ?? 0
  const result = rollD20(value, { pool, randomDie: die }), face = result.die
  return { actor: character.agent, skill, ...result, difficulty,
    success: face === 20 || face !== 1 && result.total >= difficulty }
}
export function mitigatedDamage(raw, armor) {
  return Math.max(0, Math.ceil(raw / (1 + Math.log(Math.max(0, armor) + 1))))
}
export function rewardCharacter(character, amount = 25) {
  const old = Math.floor(character.xp / 100)
  character.xp += amount
  const gained = Math.floor(character.xp / 100) - old
  character.level += gained; character.maxHp += gained * 2; character.hp += gained * 2
  character.defense += gained; character.armor += gained * 1.75
}
export function prepareRound(session, actions, randomDie = (sides) => randomInt(1, sides + 1)) {
  const characters = structuredClone(session.characters), world = structuredClone(session.world), outcomes = []
  const difficulty = 8 + session.settings.difficulty * 2
  for (const character of characters) character.effects = character.effects.filter(({ expiresRound }) => expiresRound >= session.round)
  for (const action of actions) {
    const character = characters.find(({ user }) => user === action.user)
    validatePlayerAction(character, action, world)
    const event = { user: action.user, agent: character.agent, kind: action.kind, text: action.text }
    if (['check', 'attack', 'ability'].includes(action.kind)) {
      const npc = world.npcs.find(({ id }) => id === action.target)
      if (action.kind === 'attack') { npc.hostile = true; event.target = npc.id }
      event.check = check(character, action.skill, action.kind === 'attack' ? npc.defense : difficulty, randomDie)
      world.pendingChecks = world.pendingChecks.filter(({ agent }) => agent !== character.agent)
      if (action.kind === 'attack' && event.check.success) {
        const damage = randomDie(6) + (event.check.die === 20 ? randomDie(6) : 0)
        npc.hp = Math.max(0, npc.hp - damage); event.damage = damage; event.target = npc.id
        if (npc.hp === 0) { for (const member of characters) rewardCharacter(member); event.rewardXp = 25 }
      }
      if (action.kind === 'ability') { character.energy -= 1; event.ability = action.target; event.energySpent = 1 }
    }
    if (action.kind === 'defend') character.effects.push({ name: 'Defendendo', expiresRound: session.round })
    if (action.kind === 'item') {
      const item = character.inventory.find(({ id }) => id === action.target)
      item.quantity -= 1; event.item = item.name
      // Use consumes one unit; healing/buffs require explicit administrator approval.
    }
    if (action.kind === 'rest') {
      const hp = character.hp, energy = character.energy
      character.hp = Math.min(character.maxHp, character.hp + 2)
      character.energy = Math.min(character.maxEnergy, character.energy + 1)
      event.healing = character.hp - hp; event.energyRecovered = character.energy - energy
    }
    outcomes.push(event)
  }
  for (const npc of world.npcs.filter(({ hostile, hp }) => hostile && hp > 0).slice(0, 7)) {
    const active = characters.filter(({ hp }) => hp > 0)
    if (!active.length) break
    const character = active[(world.clock + outcomes.length) % active.length], die = randomDie(20)
    const total = die + session.settings.difficulty, success = die === 20 || die !== 1 && total >= 10 + character.defense
    const raw = success ? randomDie(6) : 0
    const damage = mitigatedDamage(Math.max(0, raw - (character.effects.some(({ name }) => name === 'Defendendo') ? 2 : 0)), character.armor)
    character.hp = Math.max(0, character.hp - damage)
    outcomes.push({ kind: 'npc_attack', npcId: npc.id, agent: character.agent, die, total,
      difficulty: 10 + character.defense, success, rawDamage: raw, damage })
  }
  world.clock += 1
  return { characters, world, outcomes }
}
export function applyNarrative(prepared, output, round, difficulty) {
  const world = structuredClone(prepared.world)
  for (const event of output.combatEvents) {
    const existing = world.npcs.find(({ id }) => id === event.npcId)
    if (existing && existing.hp > 0) existing.hostile = event.hostile
    if (!existing && world.npcs.length < 100) world.npcs.push({
      id: event.npcId, name: event.name, personality: event.description, hostile: event.hostile,
      hp: 10 + difficulty * 5, maxHp: 10 + difficulty * 5, defense: 10 + difficulty, createdRound: round,
    })
  }
  for (const dialogue of output.npcDialogues) {
    if (!world.npcs.some(({ id }) => id === dialogue.npcId) && world.npcs.length < 100) world.npcs.push({
      id: dialogue.npcId, name: dialogue.name, personality: 'Personalidade revelada pelas interações.', hostile: false,
      hp: 10, maxHp: 10, defense: 10, createdRound: round,
    })
  }
  for (const update of output.proposedStateChanges) {
    if (update.kind === 'location') { world.location = update.text; if (!world.locations.includes(update.text)) world.locations.push(update.text) }
    if (update.kind === 'objective') world.objective = update.text
  }
  for (const quest of output.questUpdates) {
    const existing = world.quests.find(({ id }) => id === quest.id)
    if (existing) Object.assign(existing, quest)
    else if (world.quests.length < 100) world.quests.push({ ...quest, rewarded: false })
  }
  world.relationships ??= []
  for (const relationship of output.relationshipUpdates) {
    if (!world.npcs.some(({ id }) => id === relationship.npcId)) continue
    const existing = world.relationships.find(({ npcId, agent }) => npcId === relationship.npcId && agent === relationship.agent)
    if (existing) Object.assign(existing, relationship)
    else if (world.relationships.length < 700) world.relationships.push(relationship)
  }
  world.locations = world.locations.slice(-100)
  world.pendingChecks = output.requiredChecks.filter((entry, index, all) => all.findIndex(({ agent }) => agent === entry.agent) === index)
  world.nextActions = output.nextActions
  if (output.roundStatus === 'chapter_end') world.chapter += 1
  const publicMemories = output.memoryUpdates.filter(({ layer }) => layer !== 'private')
  for (const memory of publicMemories) {
    if (memory.layer === 'session') world.sessionMemory = memory.text
    else world.permanentMemory.push({ round, text: memory.text })
  }
  // A bounded recent synopsis is deterministic and free; original events remain immutable.
  if (round % 10 === 0) world.sessionMemory = [world.sessionMemory, output.narration.slice(0, 1000)].filter(Boolean).join('\n').slice(-2000)
  world.permanentMemory = world.permanentMemory.slice(-40)
  return world
}
