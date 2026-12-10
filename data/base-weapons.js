import { digest } from '../utils/crypto.js'
import { storedObjects } from '../models/object.model.js'
import { ordemWeaponTable, ordemAmmunitionTable } from './ordem-weapon-table.js'

// Modelos de criação: os valores de combate e de carga são definidos pela mesa.
// Categoria e peso ficam ausentes, em vez de atribuir números desconhecidos.
const pending = 'Defina dano, categoria e peso na cópia pessoal antes de usar na campanha.'
function weapon(slug, name, description, type, formation, benefit = 'Benefícios e modificadores a definir pela mesa.') {
  return {
    _id: digest(`as-torres-base-weapons-v1:${slug}`).slice(0, 24), kind: 'objects',
    data: storedObjects.parse({
      caractheristics: { name, desc: `${description} ${pending}`, age: 'Não especificada', formation,
        origin: 'Catálogo de armas base de As Torres' },
      atributes: { status: 'Modelo base', damage: { type, desc: 'Valor ou dados de dano a definir pela mesa.' },
        benefits: { desc: benefit, status: 'A configurar' } },
    }),
    source: { type: 'homebrew', title: 'Armas base de As Torres', catalog: 'base-weapons-v1',
      pendingFields: ['category', 'weight', 'damage'] },
  }
}

const special = [
  weapon('rifle-laser', 'Rifle laser',
    'Rifle de tecnologia laser para ataques a médio e longo alcance.', 'Laser', 'Tecnologia laser',
    'Alcance: médio e longo. Demais propriedades e custos de uso a definir pela mesa.'),
  weapon('canhao-de-mao-laser', 'Canhão de mão laser',
    'Canhão de mão com emissão de laser.', 'Laser', 'Tecnologia laser'),
  weapon('adagas-de-platiuno', 'Adagas de platiúno',
    'Adagas fabricadas em platiúno para combate corpo a corpo.', 'Corte / perfuração', 'Platiúno',
    'Material: platiúno. Propriedades especiais do material a definir pela mesa.'),
  weapon('escopeta-cano-longo-dois-tiros', 'Escopeta de cano longo (2 tiros por vez)',
    'Escopeta convencional de cano longo com modo de disparo de dois tiros por vez.', 'Balístico', 'Fabricação convencional',
    'Modo de disparo: dois tiros por vez. A resolução dos danos e os demais modificadores são definidos pela mesa.'),
  weapon('pistola-laser', 'Pistola laser',
    'Pistola de tecnologia laser para uso individual.', 'Laser', 'Tecnologia laser'),
  weapon('katana-desvio-plasmatico', 'Katana com desvio plasmático',
    'Katana equipada com tecnologia de desvio plasmático.', 'Corte', 'Lâmina e tecnologia de desvio plasmático',
    'Função especial: desvio plasmático. Ativação, custos e efeitos a definir pela mesa.'),
]

const conventional = [
  ['rifle', 'Rifle', 'Rifle convencional, sem tecnologia laser.', 'Balístico'],
  ['canhao-de-mao', 'Canhão de mão', 'Canhão de mão convencional, sem tecnologia laser.', 'Balístico'],
  ['pistola', 'Pistola', 'Pistola convencional, sem tecnologia laser.', 'Balístico'],
  ['revolver', 'Revólver', 'Arma de fogo convencional com tambor.', 'Balístico'],
  ['escopeta', 'Escopeta', 'Escopeta convencional. O modo de dois tiros é um modelo separado.', 'Balístico'],
  ['submetralhadora', 'Submetralhadora', 'Submetralhadora convencional.', 'Balístico'],
  ['fuzil-de-assalto', 'Fuzil de assalto', 'Fuzil de assalto convencional.', 'Balístico'],
  ['fuzil-de-precisao', 'Fuzil de precisão', 'Fuzil convencional voltado a ataques de precisão.', 'Balístico'],
  ['metralhadora', 'Metralhadora', 'Metralhadora convencional.', 'Balístico'],
  ['arco', 'Arco', 'Arco convencional para disparar flechas.', 'Perfuração'],
  ['besta', 'Besta', 'Besta convencional para disparar virotes.', 'Perfuração'],
  ['faca', 'Faca', 'Faca convencional para combate corpo a corpo.', 'Corte / perfuração'],
  ['adaga', 'Adaga', 'Adaga convencional, sem o material platiúno.', 'Corte / perfuração'],
  ['facao', 'Facão', 'Facão convencional.', 'Corte'],
  ['bastao', 'Bastão', 'Bastão convencional para combate corpo a corpo.', 'Impacto'],
  ['espada', 'Espada', 'Espada convencional.', 'Corte / perfuração'],
  ['katana', 'Katana', 'Katana convencional, sem desvio plasmático.', 'Corte'],
  ['machado', 'Machado', 'Machado convencional.', 'Corte'],
  ['marreta', 'Marreta', 'Marreta convencional para ataques de impacto.', 'Impacto'],
  ['lanca', 'Lança', 'Lança convencional para combate corpo a corpo.', 'Perfuração'],
  ['lanca-granadas', 'Lança-granadas', 'Lança-granadas convencional. A área e os efeitos são definidos pela mesa.', 'Explosão'],
  ['bazuca', 'Bazuca', 'Arma pesada convencional. A área e os efeitos são definidos pela mesa.', 'Explosão'],
  ['lanca-chamas', 'Lança-chamas', 'Arma convencional de chamas. A área e os efeitos são definidos pela mesa.', 'Chamas'],
].map(([slug, name, description, type]) => weapon(slug, name, description, type, 'Fabricação convencional'))

const drafts = [...special, ...conventional]

// Conserva os IDs existentes. Os quatro nomes genéricos passam a identificar
// expressamente a arma da tabela usada como base, sem duplicar seus modelos.
const aliases = new Map([
  ['Rifle', ['Fuzil de caça', 'Fuzil de caça (rifle)']],
  ['Escopeta', ['Espingarda', 'Espingarda (escopeta)']],
  ['Adaga', ['Punhal', 'Punhal (adaga)']],
  ['Facão', ['Machete', 'Machete (facão)']],
])
const revision = 'table-3-3-v2'

function withTable(document, row, name = row.name) {
  const values = `Categoria: ${row.category}. Dano: ${row.damage}. Crítico: ${row.critical}. Alcance: ${row.range}. Tipo: ${row.type}. Espaços: ${row.spaces}.`
  const classification = `${row.group}. ${row.handling}.`
  const ammunition = row.ammunition ? ` Munição: ${row.ammunition}.` : ''
  return {
    ...document,
    data: storedObjects.parse({
      // Categoria 0/— fica transcrita, sem convertê-la a I. O contrato atual
      // aceita somente I–VII; todos os valores também constam na descrição.
      ...(!['0', '—'].includes(row.category) ? { category: row.category } : {}),
      caractheristics: { name, desc: `${row.name} — Tabela 3.3: Armas. ${classification} ${values}${ammunition} Peso não informado no anexo; espaços são unidades de inventário.`,
        age: 'Não especificada', formation: row.group === 'Munições' ? 'Munição convencional' : 'Fabricação convencional',
        origin: 'Ordem Paranormal RPG — Tabela 3.3: Armas (anexo fornecido)' },
      atributes: { status: 'Dados da Tabela 3.3',
        damage: { ...(row.type !== '—' ? { type: row.type } : {}), desc: values },
        benefits: { desc: `${classification}${ammunition} Benefícios adicionais não informados na tabela.`,
          status: 'Conforme tabela; sem bônus adicionais informados' } },
    }),
    source: { type: 'homebrew', title: 'Ordem Paranormal RPG — Tabela 3.3: Armas (anexo fornecido)',
      catalog: 'base-weapons-v1', revision, table: '3.3', tableRow: row,
      pendingFields: ['weight'],
    },
  }
}

const usedRows = new Set()
const revised = drafts.map((document) => {
  const name = document.data.caractheristics.name
  const [tableName, displayName] = aliases.get(name) ?? [name, name]
  const row = ordemWeaponTable.find((entry) => entry.name === tableName)
  if (!row) return { ...document, source: { ...document.source, revision,
    attachmentNote: 'Modelo ausente da Tabela 3.3 fornecida; valores e efeitos especiais continuam a definir.' } }
  usedRows.add(row.name)
  return withTable(document, row, displayName)
})

export const baseWeapons = [...revised,
  ...[...ordemWeaponTable.filter(({ name }) => !usedRows.has(name)), ...ordemAmmunitionTable].map((row) =>
    withTable({ _id: digest(`as-torres-base-weapons-v1:${row.slug}`).slice(0, 24), kind: 'objects' }, row)),
]

export const originalBaseWeapons = baseWeapons.slice(0, drafts.length)
