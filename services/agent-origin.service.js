import { z } from 'zod'
import { obj, skillNames, str } from '../models/shared.js'
import { fail } from '../utils/errors.js'

export const agentSkillKeys = [...skillNames.split(' ').filter((key) => key !== 'misticism'), 'investigation']

// Ordem Paranormal RPG, PDF fornecido pelo usuário, pp. impressas 16–21.
// Resumos dos poderes; escolhas e efeitos condicionais ficam registrados na ficha.
const origin = (id, name, skills, power, description, extra = {}) =>
  ({ id, name, skills, ability: { name: power, description }, ...extra })

const origins = [
  origin('academico', 'Acadêmico', ['science', 'investigation'], 'Saber é Poder',
    'Ao fazer um teste de Intelecto, pode gastar 2 PE para receber +5.'),
  origin('agente-de-saude', 'Agente de Saúde', ['intuition', 'medicine'], 'Técnica Medicinal',
    'Some seu Intelecto aos PV que você recupera ao curar um personagem.'),
  origin('amnesico', 'Amnésico', [], 'Vislumbres do Passado',
    'Uma vez por sessão, faça um teste de Intelecto (DT 10) para reconhecer pessoas ou lugares anteriores à perda de memória. Se passar, ganha 1d4 PE temporários e pode receber uma informação do mestre.',
    { skillChoices: 2, skillChoiceHint: 'Escolha duas perícias definidas pelo mestre.' }),
  origin('artista', 'Artista', ['art', 'decieving'], 'Magnum Opus',
    'Uma vez por missão, pode ser reconhecido por uma obra em uma cena de interação. Recebe +5 em testes de Presença e perícias desse atributo contra quem o reconheceu; o mestre pode permitir o bônus em outras situações de reconhecimento.'),
  origin('atleta', 'Atleta', ['acrobacy', 'atlethics'], '110%',
    'Pode gastar 2 PE para receber +5 em um teste de perícia com Força ou Agilidade, exceto Luta e Pontaria.'),
  origin('chef', 'Chef', ['fortitude', 'profession'], 'Ingrediente Secreto',
    'Ao cozinhar na ação alimentar-se de um interlúdio, você e os companheiros que se alimentarem recebem os benefícios de dois pratos. Benefícios iguais se acumulam.',
    { profession: 'Cozinheiro' }),
  origin('criminoso', 'Criminoso', ['crime', 'furtivity'], 'O Crime Compensa',
    'Ao terminar uma missão, escolha um item encontrado nela. Na missão seguinte, pode levá-lo sem consumir seu limite de itens por patente.'),
  origin('cultista-arrependido', 'Cultista Arrependido', ['ocultism', 'religion'], 'Traços do Outro Lado',
    'Escolha um poder paranormal. Sua Sanidade inicial é metade da normal de sua classe.',
    { choice: { key: 'paranormalPower', label: 'Poder paranormal escolhido', description: true } }),
  origin('desgarrado', 'Desgarrado', ['fortitude', 'surviving'], 'Calejado',
    'Recebe +1 PV para cada 5% de NEX.'),
  origin('engenheiro', 'Engenheiro', ['profession', 'technology'], 'Ferramenta Favorita',
    'Escolha um item que não seja arma. Sua categoria é reduzida em um para você.',
    { choice: { key: 'item', label: 'Item favorito (exceto armas)' } }),
  origin('executivo', 'Executivo', ['diplomacy', 'profession'], 'Processo Otimizado',
    'Pode gastar 2 PE para receber +5 em um teste de perícia de um teste estendido ou ao revisar documentos físicos ou digitais.'),
  origin('investigador', 'Investigador', ['investigation', 'perception'], 'Faro para Pistas',
    'Uma vez por cena, pode gastar 1 PE para receber +5 em um teste para procurar pistas.'),
  origin('lutador', 'Lutador', ['fight', 'reflex'], 'Mão Pesada',
    'Recebe +2 no dano de ataques corpo a corpo.'),
  origin('magnata', 'Magnata', ['diplomacy', 'piloting'], 'Patrocinador da Ordem',
    'Seu limite de crédito é considerado uma categoria acima do atual.'),
  origin('mercenario', 'Mercenário', ['initiative', 'intimidating'], 'Posição de Combate',
    'No primeiro turno de uma cena de ação, pode gastar 2 PE para ganhar uma ação de movimento adicional.'),
  origin('militar', 'Militar', ['acuracy', 'tatics'], 'Para Bellum',
    'Recebe +2 no dano com armas de fogo.'),
  origin('operario', 'Operário', ['fortitude', 'profession'], 'Ferramenta de Trabalho',
    'Escolha uma arma simples ou tática que o mestre aceite como ferramenta de sua profissão. Você tem proficiência nela e recebe +1 em ataque, dano e margem de ameaça ao usá-la.',
    { choice: { key: 'weapon', label: 'Arma usada como ferramenta (definida com o mestre)' } }),
  origin('policial', 'Policial', ['perception', 'acuracy'], 'Patrulha',
    'Recebe +2 em Defesa.'),
  origin('religioso', 'Religioso', ['religion', 'force'], 'Acalentar',
    'Recebe +5 em Religião para acalmar. A pessoa acalmada recupera 1d6 + sua Presença em Sanidade.'),
  origin('servidor-publico', 'Servidor Público', ['intuition', 'force'], 'Espírito Cívico',
    'Ao ajudar em um teste, pode gastar 1 PE para aumentar em +2 o bônus concedido.'),
  origin('teorico-da-conspiracao', 'Teórico da Conspiração', ['investigation', 'ocultism'], 'Eu Já Sabia',
    'Recebe resistência a dano mental igual ao seu Intelecto.'),
  origin('ti', 'T.I.', ['investigation', 'technology'], 'Motor de Busca',
    'Com acesso à internet e a critério do mestre, pode gastar 2 PE para trocar um teste de qualquer perícia por Tecnologia.'),
  origin('trabalhador-rural', 'Trabalhador Rural', ['training', 'surviving'], 'Desbravador',
    'Pode gastar 2 PE para receber +5 em Adestramento ou Sobrevivência. Terreno difícil não reduz seu deslocamento.'),
  origin('trambiqueiro', 'Trambiqueiro', ['crime', 'decieving'], 'Impostor',
    'Uma vez por cena, pode gastar 2 PE para substituir um teste de qualquer perícia por Enganação.'),
  origin('universitario', 'Universitário', ['currents', 'investigation'], 'Dedicação',
    'Recebe +1 PE inicial e mais +1 nos NEX 15%, 25% e seguintes intervalos de 10%. Seu limite de PE por turno aumenta em 1, sem alterar a DT de efeitos.'),
  origin('vitima', 'Vítima', ['reflex', 'force'], 'Cicatrizes Psicológicas',
    'Recebe +1 de Sanidade para cada 5% de NEX.'),
]

export const agentOriginCatalog = { origins, skillKeys: agentSkillKeys }

const selectionSchema = obj({
  id: z.enum(origins.map(({ id }) => id)),
  skills: z.array(z.enum(agentSkillKeys)).max(2).default([]),
  choices: obj({ item: str.optional(), weapon: str.optional(), paranormalPower: str.optional(),
    powerDescription: str.optional() }).default({}),
})

export function parseOriginSelection(selection) {
  if (selection === undefined) return null
  const { id, skills, choices } = selectionSchema.parse(selection)
  const preset = origins.find((entry) => entry.id === id)
  if (skills.length !== (preset.skillChoices ?? 0) || new Set(skills).size !== skills.length)
    fail(422, 'Escolha duas perícias distintas definidas pelo mestre para Amnésico; outras origens têm perícias fixas.')
  const allowedChoices = preset.choice ? [preset.choice.key, ...(preset.choice.description ? ['powerDescription'] : [])] : []
  if (Object.keys(choices).some((key) => !allowedChoices.includes(key)) || allowedChoices.some((key) => !choices[key]))
    fail(422, 'Preencha apenas as escolhas exigidas pelo poder da origem, incluindo a descrição do poder paranormal.')
  return { preset, trained: [...preset.skills, ...skills], choices }
}

export function trainSkills(habilities, trained) {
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
  habilities.extras = { ...habilities.extras, dossier: { ...dossier, skills } }
}

export function applyOrigin(data, selection) {
  if (!selection) return data
  const { preset, trained, choices } = selection
  trainSkills(data.habilities, trained)
  const dossier = data.habilities.extras.dossier
  const detail = preset.choice ? ` ${preset.choice.label}: ${choices[preset.choice.key]}.` : ''
  const abilities = [{ ...preset.ability, description: preset.ability.description + detail, origin: preset.id }]
  if (choices.paranormalPower) abilities.push({ name: choices.paranormalPower,
    description: choices.powerDescription, origin: preset.id })
  data.caractheristics.origin = preset.name
  data.habilities.extras.dossier = {
    ...dossier, nex: dossier.nex ?? 5,
    origin: { id: preset.id, skills: trained, choices, ...(preset.profession ? { profession: preset.profession } : {}) },
    abilities: [...abilities, ...(Array.isArray(dossier.abilities) ? dossier.abilities : [])],
  }
  return data
}
