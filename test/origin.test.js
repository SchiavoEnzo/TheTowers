import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepareNewAgent } from '../services/agent-class.service.js'
import { agentOriginCatalog } from '../services/agent-origin.service.js'

const example = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
const create = (selection, overrides = {}) => prepareNewAgent({ ...structuredClone(example), ...overrides, originSelection: selection })
const invalid = (callback) => assert.throws(callback, (error) => error.status === 422 || error.name === 'ZodError')

test('as 26 origens do PDF cadastram as perícias e poderes, inclusive com classe personalizada', () => {
  const expected = [
    ['Acadêmico', 'science', 'investigation', 'Saber é Poder'],
    ['Agente de Saúde', 'intuition', 'medicine', 'Técnica Medicinal'],
    ['Amnésico', 'medicine', 'technology', 'Vislumbres do Passado'],
    ['Artista', 'art', 'decieving', 'Magnum Opus'],
    ['Atleta', 'acrobacy', 'atlethics', '110%'],
    ['Chef', 'fortitude', 'profession', 'Ingrediente Secreto'],
    ['Criminoso', 'crime', 'furtivity', 'O Crime Compensa'],
    ['Cultista Arrependido', 'ocultism', 'religion', 'Traços do Outro Lado'],
    ['Desgarrado', 'fortitude', 'surviving', 'Calejado'],
    ['Engenheiro', 'profession', 'technology', 'Ferramenta Favorita'],
    ['Executivo', 'diplomacy', 'profession', 'Processo Otimizado'],
    ['Investigador', 'investigation', 'perception', 'Faro para Pistas'],
    ['Lutador', 'fight', 'reflex', 'Mão Pesada'],
    ['Magnata', 'diplomacy', 'piloting', 'Patrocinador da Ordem'],
    ['Mercenário', 'initiative', 'intimidating', 'Posição de Combate'],
    ['Militar', 'acuracy', 'tatics', 'Para Bellum'],
    ['Operário', 'fortitude', 'profession', 'Ferramenta de Trabalho'],
    ['Policial', 'perception', 'acuracy', 'Patrulha'],
    ['Religioso', 'religion', 'force', 'Acalentar'],
    ['Servidor Público', 'intuition', 'force', 'Espírito Cívico'],
    ['Teórico da Conspiração', 'investigation', 'ocultism', 'Eu Já Sabia'],
    ['T.I.', 'investigation', 'technology', 'Motor de Busca'],
    ['Trabalhador Rural', 'training', 'surviving', 'Desbravador'],
    ['Trambiqueiro', 'crime', 'decieving', 'Impostor'],
    ['Universitário', 'currents', 'investigation', 'Dedicação'],
    ['Vítima', 'reflex', 'force', 'Cicatrizes Psicológicas'],
  ]
  assert.equal(agentOriginCatalog.origins.length, expected.length)
  assert.equal(new Set(agentOriginCatalog.origins.map(({ id }) => id)).size, expected.length)
  for (const [index, preset] of agentOriginCatalog.origins.entries()) {
    const [name, first, second, power] = expected[index]
    const choices = preset.choice ? { [preset.choice.key]: 'Escolha do jogador',
      ...(preset.choice.description ? { powerDescription: 'Descrição do poder escolhido.' } : {}) } : {}
    const data = create({ id: preset.id, skills: preset.skillChoices ? [first, second] : [], choices })
    assert.equal(data.caractheristics.origin, name)
    assert.equal(data.class, example.class)
    assert.equal(data.originSelection, undefined)
    const dossier = data.habilities.extras.dossier
    assert.deepEqual(Object.keys(dossier.skills).sort(), [first, second].sort())
    for (const key of [first, second]) {
      assert.equal(data.habilities.lasts[key], 5)
      assert.deepEqual(dossier.skills[key], { training: 5, other: 0 })
    }
    assert.equal(dossier.abilities[0].name, power)
    assert.ok(dossier.abilities[0].description.length > 10)
    if (preset.profession) assert.equal(dossier.origin.profession, 'Cozinheiro')
    if (preset.choice) assert.match(dossier.abilities[0].description, /Escolha do jogador/)
    if (preset.choice?.description) assert.deepEqual(dossier.abilities[1], {
      name: choices.paranormalPower, description: choices.powerDescription, origin: preset.id,
    })
  }
})

test('sobreposição com classe exige substituições sem acumular +10 na mesma perícia', () => {
  const selection = { id: 'combatente', groupSkills: ['fight', 'reflex'], additionalSkills: ['science', 'art', 'crime'],
    replacementSkills: ['medicine', 'technology'] }
  const data = create({ id: 'lutador' }, { classSelection: selection })
  assert.equal(Object.keys(data.habilities.extras.dossier.skills).length, 7)
  assert.equal(data.habilities.lasts.fight, 5)
  assert.equal(data.habilities.lasts.reflex, 5)
  assert.equal(data.habilities.lasts.medicine, 5)
  assert.deepEqual(data.habilities.extras.dossier.abilities.map(({ name }) => name), ['Mão Pesada', 'Ataque Especial'])
  for (const replacements of [[], ['medicine'], ['fight', 'technology'], ['medicine', 'medicine'], ['science', 'technology']])
    invalid(() => create({ id: 'lutador' }, { classSelection: { ...selection, replacementSkills: replacements } }))
})

test('perícias da origem podem ser especialidades de Perito, mas não escolhas adicionais repetidas', () => {
  const selection = { id: 'especialista', groupSkills: [],
    additionalSkills: ['art', 'crime', 'intuition', 'technology', 'initiative', 'perception', 'medicine', 'reflex', 'religion'],
    specialties: ['science', 'investigation'] }
  const data = create({ id: 'academico' }, { classSelection: selection })
  assert.deepEqual(data.habilities.extras.dossier.abilities.find(({ name }) => name === 'Perito').specialties, selection.specialties)
  invalid(() => create({ id: 'academico' }, { classSelection: { ...selection,
    additionalSkills: ['science', ...selection.additionalSkills.slice(1)] } }))
})

test('Amnésico exige duas perícias válidas e cada poder exige somente suas próprias escolhas', () => {
  for (const selection of [null, { id: 'inexistente' }, { id: 'amnesico' },
    { id: 'amnesico', skills: ['fight', 'fight'] }, { id: 'amnesico', skills: ['misticism', 'fight'] },
    { id: 'academico', skills: ['fight', 'reflex'] }, { id: 'engenheiro' }, { id: 'operario' },
    { id: 'cultista-arrependido' }, { id: 'cultista-arrependido', choices: { paranormalPower: 'Poder' } },
    { id: 'engenheiro', choices: { item: ' ' } }, { id: 'academico', choices: { item: 'Lanterna' } }])
    invalid(() => create(selection))
})

test('aplicação preserva bônus, treinamento superior, habilidades existentes e extras do usuário', () => {
  const input = structuredClone(example)
  input.habilities.lasts.science = 18
  input.habilities.lasts.investigation = 2
  input.habilities.extras = { custom: true, dossier: { custom: 'nota', skills: {
    science: { training: 15, other: 3 }, investigation: { training: 0, other: 2 },
  }, abilities: [{ name: 'Habilidade própria', description: 'Preservar' }] } }
  const data = create({ id: 'academico' }, input)
  assert.equal(data.habilities.lasts.science, 18)
  assert.equal(data.habilities.lasts.investigation, 7)
  assert.equal(data.habilities.extras.custom, true)
  assert.equal(data.habilities.extras.dossier.custom, 'nota')
  assert.equal(data.habilities.extras.dossier.abilities[1].name, 'Habilidade própria')
  assert.equal(input.habilities.lasts.investigation, 2)
})
