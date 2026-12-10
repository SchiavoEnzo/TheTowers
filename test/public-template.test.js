import { revisionHeaders, rememberRevision } from '../test-support/revision-client.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dispatch } from '../routes/index.js'
import { handleApiError } from '../utils/errors.js'
import { schemas } from '../models/index.js'
import { ordemClassAbilities } from '../data/ordem-class-abilities.js'
import { ordemRituals } from '../data/ordem-rituals.js'
import { ordemParanormalPowers, ordemRitualReferences } from '../data/ordem-paranormal-powers.js'
import { baseWeapons, originalBaseWeapons } from '../data/base-weapons.js'
import { ordemWeaponTable, ordemAmmunitionTable } from '../data/ordem-weapon-table.js'
import { storedObjects } from '../models/object.model.js'
import { seedPublicTemplates, publicSeedId, paranormalSeedId, weaponSeedId, weaponTableSeedId, publicSeedDocuments } from '../database/public-templates.seed.js'

const user = 'a'.repeat(24), other = 'b'.repeat(24)
async function request(db, path, method = 'GET', body, query = {}, actor = user) {
  const res = { statusCode: 200, headers: {}, status(code) { this.statusCode = code; return this },
    setHeader(key, value) { this.headers[key] = value }, json(value) { this.body = value; return this }, end() { return this } }
  try { await dispatch(db, path.split('/'), { method, body, query, headers: revisionHeaders(db, path, method, body) }, res, actor ? { user: actor } : undefined) }
  catch (error) { handleApiError(error, res) }
  rememberRevision(db, path, res.body, body)
  return res
}
function memory() {
  const publicRows = new Map(), privateRows = new Map(), migrations = new Map(), filters = []
  const db = {
    client: { withSession: (callback) => callback({ withTransaction: (callback) => callback() }) },
    collection(name) {
      if (name === 'public') return {
        find(filter) { filters.push(filter); return { sort() { return this }, limit() { return this }, async toArray() { return [...publicRows.values()] } } },
        async findOne({ _id, kind }) { const row = publicRows.get(_id); return row && (!kind || kind.$in.includes(row.kind)) ? structuredClone(row) : null },
        async updateOne({ _id }, { $setOnInsert }) { if (!publicRows.has(_id)) publicRows.set(_id, structuredClone($setOnInsert)) },
        async bulkWrite(operations) { for (const { updateOne } of operations) {
          const key = updateOne.filter._id, previous = publicRows.get(key)
          if (previous && updateOne.filter['source.catalog'])
            assert.equal(previous.source?.catalog, updateOne.filter['source.catalog'], 'A revisão deve selecionar somente o catálogo de armas.')
          if (updateOne.update.$set) publicRows.set(key, { ...previous, _id: key, ...structuredClone(updateOne.update.$set) })
          else if (!previous) publicRows.set(key, structuredClone(updateOne.update.$setOnInsert))
        } },
      }
      if (name === 'records') return {
        async findOne({ _id, owner, kind }) { const row = privateRows.get(_id); return row && row.owner === owner && row.kind === kind ? structuredClone(row) : null },
        async insertOne(document) { privateRows.set(document._id, structuredClone(document)) },
        async updateOne({ _id }, { $set }) { Object.assign(privateRows.get(_id), structuredClone($set)) },
      }
      if (name === 'migrations') return {
        async findOne({ _id }) { return migrations.get(_id) },
        async updateOne({ _id }, { $set }) { migrations.set(_id, $set) },
      }
      throw new Error('Coleção inesperada: ' + name)
    },
  }
  return { db, publicRows, privateRows, migrations, filters }
}

test('catálogo contém 104 habilidades válidas, custos e pré-requisitos, sem duplicar poderes comuns', () => {
  assert.equal(ordemClassAbilities.length, 104)
  assert.equal(new Set(ordemClassAbilities.map(({ _id }) => _id)).size, 104)
  for (const document of ordemClassAbilities) {
    assert.match(document._id, /^[a-f0-9]{24}$/)
    assert.equal(document.kind, 'homebrews')
    assert.equal(document.owner, undefined)
    assert.deepEqual(schemas.homebrews.parse(document.data), document.data)
    assert.equal(document.data.category, 'ability')
    assert.ok(document.source.page >= 23 && document.source.page <= 34)
    assert.deepEqual(document.source.printedRange, [23, 34])
  }
  const named = (name) => ordemClassAbilities.find((row) => row.data.name === name)
  assert.equal(ordemClassAbilities.filter(({ data }) => data.name === 'Transcender').length, 1)
  assert.deepEqual(named('Transcender').data.extras.rules.classes, ['combatente', 'especialista', 'ocultista'])
  assert.equal(named('Proteção Pesada').data.extras.rules.minNex, 30)
  assert.equal(named('Segurar o Gatilho').data.extras.rules.minNex, 60)
  assert.equal(named('Mestre em Elemento').data.extras.rules.prerequisites, 'Especialista em Elemento no elemento escolhido; NEX 45%')
  assert.equal(named('Reanimação').data.extras.rules.peCost, '10 PE')
  assert.equal(named('Absorver Agonia').source.continuationPage, 35)
  for (const role of ['combatente', 'especialista']) {
    const trails = ordemClassAbilities.filter(({ data }) => data.extras.rules.type === 'track' && data.extras.rules.classes.includes(role))
    assert.equal(trails.length, 20)
    assert.equal(new Set(trails.map(({ data }) => data.extras.rules.track)).size, 5)
  }
})

test('seed é repetível, completa cargas parciais e preserva modelos já publicados', async () => {
  const { db, publicRows, migrations } = memory()
  const preserved = structuredClone(ordemClassAbilities[0])
  preserved.data.desc = 'Descrição já existente'
  publicRows.set(preserved._id, preserved)
  await seedPublicTemplates(db)
  assert.equal(publicRows.size, publicSeedDocuments.length)
  assert.equal(publicRows.get(preserved._id).data.desc, 'Descrição já existente')
  assert.deepEqual(migrations.get(publicSeedId), { completed: true, count: 104 })
  assert.deepEqual(migrations.get(paranormalSeedId), { completed: true, count: 115 })
  assert.deepEqual(migrations.get(weaponSeedId), { completed: true, count: 29 })
  assert.deepEqual(migrations.get(weaponTableSeedId), { completed: true, count: 49 })
  await seedPublicTemplates(db)
  assert.equal(publicRows.size, publicSeedDocuments.length)
})

test('carga das páginas 114–143 roda em banco com a carga anterior já concluída', async () => {
  const { db, publicRows, migrations, filters } = memory()
  migrations.set(publicSeedId, { completed: true, count: 104 })
  migrations.set(weaponSeedId, { completed: true, count: 29 })
  migrations.set(weaponTableSeedId, { completed: true, count: 49 })
  await seedPublicTemplates(db)
  assert.deepEqual([ordemRituals.length, ordemParanormalPowers.length, ordemRitualReferences.length], [82, 22, 11])
  assert.equal(publicRows.size, 115)
  for (const row of publicRows.values()) {
    assert.deepEqual(schemas.homebrews.parse(row.data), row.data)
    assert.deepEqual(row.source.printedRange, [114, 143])
    assert.ok(row.source.page >= 114 && row.source.page <= 143)
  }
  await request(db, 'public', 'GET', undefined, { category: 'ritual' })
  assert.equal(filters[0]['data.category'], 'ritual')
  const weapon = ordemRituals.find(({ data }) => data.name === 'Amaldiçoar Arma')
  const copy = await request(db, `public/${weapon._id}/copy`, 'POST')
  assert.equal(copy.statusCode, 201)
  assert.deepEqual(copy.body.data.elements, ['Conhecimento', 'Energia', 'Morte', 'Sangue'])
  assert.equal(copy.body.data.extras.peCost, 1)
  assert.equal(copy.body.data.extras.source.page, 124)
})

test('armas base são adicionadas a um catálogo existente e copiadas sem inventar valores de carga ou dano', async () => {
  const { db, publicRows, migrations } = memory()
  migrations.set(publicSeedId, { completed: true, count: 104 })
  migrations.set(paranormalSeedId, { completed: true, count: 115 })
  const existing = { ...structuredClone(baseWeapons[0]), _id: 'f'.repeat(24) }
  existing.data.caractheristics.name = 'Modelo já publicado pela campanha'
  publicRows.set(existing._id, structuredClone(existing))
  await seedPublicTemplates(db)
  assert.equal(baseWeapons.length, 49)
  assert.equal(publicRows.size, 50)
  assert.deepEqual(publicRows.get(existing._id), existing)
  assert.deepEqual(migrations.get(weaponSeedId), { completed: true, count: 29 })
  const rifle = baseWeapons.find(({ data }) => data.caractheristics.name === 'Rifle laser')
  const shotgun = baseWeapons.find(({ data }) => data.caractheristics.name === 'Escopeta de cano longo (2 tiros por vez)')
  assert.match(rifle.data.atributes.benefits.desc, /médio e longo/)
  assert.match(shotgun.data.atributes.benefits.desc, /dois tiros por vez/)
  const copied = await request(db, `public/${rifle._id}/copy`, 'POST')
  assert.equal(copied.statusCode, 201)
  assert.equal(copied.body.kind, 'objects')
  assert.equal(copied.body.owner, user)
  assert.deepEqual(copied.body.data, rifle.data)
  assert.deepEqual(storedObjects.parse(copied.body.data), rifle.data)
  assert.equal(copied.body.data.category, undefined)
  assert.equal(copied.body.data.weight, undefined)
  assert.equal(copied.body.data.atributes.damage.physical, undefined)
  const completed = { ...copied.body.data, category: 'II', weight: 1.5 }
  assert.deepEqual(schemas.objects.parse(completed), completed)
  await seedPublicTemplates(db)
  assert.equal(publicRows.size, 50)
})

test('tabela preserva dados literais, munições e desconhecidos sem transformar dados em médias ou espaços em peso', () => {
  assert.equal(ordemWeaponTable.length, 35)
  assert.equal(ordemAmmunitionTable.length, 6)
  const named = (name) => baseWeapons.find(({ source }) => source.tableRow?.name === name)
  assert.equal(named('Pistola').source.tableRow.damage, '1d12')
  assert.equal(named('Pistola').source.tableRow.critical, '18')
  assert.equal(named('Espingarda').source.tableRow.damage, '4d6')
  assert.equal(named('Bazuca').source.tableRow.type, 'I')
  assert.equal(named('Bazuca').source.tableRow.damage, '10d8')
  assert.equal(named('Bastão').source.tableRow.damage, '1d6/1d8')
  assert.equal(named('Cajado').source.tableRow.damage, '1d6/1d6')
  assert.equal(named('Espada').source.tableRow.damage, '1d8/1d10')
  assert.equal(named('Revólver').source.tableRow.critical, '19/x3')
  assert.equal(named('Coronhada').source.tableRow.spaces, '—')
  assert.equal(named('Faca').source.tableRow.category, '0')
  assert.match(named('Faca').data.atributes.damage.desc, /Categoria: 0\./)
  assert.equal(named('Faca').data.category, undefined)
  assert.equal(named('Flechas').source.tableRow.damage, '—')
  assert.equal(named('Cartuchos').source.tableRow.category, 'I')
  for (const document of baseWeapons) {
    assert.deepEqual(storedObjects.parse(document.data), document.data)
    assert.equal(document.data.weight, undefined)
    assert.equal(document.data.atributes.damage.physical, undefined)
    const row = document.source.tableRow
    if (row) {
      assert.ok(document.data.caractheristics.desc.includes(`Espaços: ${row.spaces}.`))
      assert.ok(document.data.atributes.damage.desc.includes(`Dano: ${row.damage}.`))
    }
  }
  assert.equal(baseWeapons.filter(({ source }) => !source.tableRow).length, 8)
})

test('revisão atualiza armas já instaladas sem alterar cópias pessoais e não reaplica após concluída', async () => {
  const { db, publicRows, privateRows, migrations } = memory()
  migrations.set(publicSeedId, { completed: true })
  migrations.set(paranormalSeedId, { completed: true })
  migrations.set(weaponSeedId, { completed: true, count: 29 })
  for (const document of originalBaseWeapons) {
    const previous = structuredClone(document)
    previous.data.atributes.damage.desc = 'Dano a definir'
    publicRows.set(document._id, previous)
  }
  const pistol = baseWeapons.find(({ data }) => data.caractheristics.name === 'Pistola')
  const personal = { ...structuredClone(publicRows.get(pistol._id)), _id: other, owner: user }
  privateRows.set(other, structuredClone(personal))
  await seedPublicTemplates(db)
  assert.equal(publicRows.size, 49)
  assert.deepEqual(publicRows.get(pistol._id), pistol)
  assert.deepEqual(privateRows.get(other), personal)
  const copied = await request(db, `public/${pistol._id}/copy`, 'POST')
  assert.equal(copied.statusCode, 201)
  assert.deepEqual(copied.body.data, pistol.data)
  publicRows.get(pistol._id).data.atributes.damage.desc = 'Alteração posterior da mesa'
  await seedPublicTemplates(db)
  assert.equal(publicRows.get(pistol._id).data.atributes.damage.desc, 'Alteração posterior da mesa')
})

test('consulta pública exige login e permite pesquisar categoria, classe, trilha e paginação pelo Homebrew', async () => {
  const { db, filters } = memory()
  assert.equal((await request(db, 'public', 'GET', undefined, {}, null)).statusCode, 401)
  assert.equal((await request(db, 'homebrews', 'GET', undefined, { scope: 'public', category: 'ability',
    class: 'combatente', track: 'Guerreiro', q: 'A.*[B]', before: 'c'.repeat(24) })).statusCode, 200)
  const filter = filters[0]
  assert.equal(filter.kind, 'homebrews')
  assert.equal(filter['data.category'], 'ability')
  assert.equal(filter['data.extras.rules.classes'], 'combatente')
  assert.equal(filter['data.extras.rules.track'], 'Guerreiro')
  assert.equal(filter.$or[0]['data.name'].$regex, 'A\\.\\*\\[B\\]')
  assert.deepEqual(filter._id, { $lt: 'c'.repeat(24) })
  assert.equal(Object.hasOwn(filter, 'owner'), false)
  for (const query of [{ scope: 'all' }, { scope: 'public', category: 'invalid' },
    { scope: 'public', class: 'invalida' }, { scope: 'public', before: 'invalido' }])
    assert.equal((await request(db, 'homebrews', 'GET', undefined, query)).statusCode, 422)
})

test('modelos públicos são imutáveis pela API; cópias são pessoais, independentes e editáveis', async () => {
  const { db, publicRows, privateRows } = memory()
  const template = structuredClone(ordemClassAbilities[0])
  publicRows.set(template._id, template)
  const path = 'public/' + template._id
  const visible = await request(db, path)
  assert.equal(visible.body.visibility, 'public')
  assert.equal(visible.body.owner, undefined)
  assert.equal((await request(db, path, 'PUT', template.data)).statusCode, 405)
  assert.equal((await request(db, path, 'DELETE')).statusCode, 405)
  const first = await request(db, path + '/copy', 'POST')
  const second = await request(db, path + '/copy', 'POST', undefined, {}, other)
  assert.equal(first.statusCode, 201)
  assert.equal(second.statusCode, 201)
  assert.notEqual(first.body._id, second.body._id)
  assert.equal(first.body.owner, user)
  assert.equal(second.body.owner, other)
  assert.equal(first.body.data.name, template.data.name)
  assert.deepEqual(first.body.data.extras.source, template.source)
  const edited = { ...first.body.data, desc: 'Minha versão' }
  assert.equal((await request(db, 'homebrews/' + first.body._id, 'PUT', edited)).statusCode, 200)
  assert.equal(privateRows.get(first.body._id).data.desc, 'Minha versão')
  assert.equal(privateRows.get(second.body._id).data.desc, template.data.desc)
  assert.deepEqual(publicRows.get(template._id), template)
})

test('publicação aceita somente registros próprios e guarda uma cópia sem dados da conta', async () => {
  const { db, publicRows, privateRows } = memory()
  const recordId = 'd'.repeat(24)
  const data = structuredClone(ordemClassAbilities[0].data)
  privateRows.set(recordId, { _id: recordId, kind: 'homebrews', owner: user, inviteHash: 'privado', data: structuredClone(data) })
  assert.equal((await request(db, 'public', 'POST', { kind: 'homebrews', recordId }, {}, other)).statusCode, 404)
  assert.equal((await request(db, 'public', 'POST', { kind: 'agents', recordId })).statusCode, 422)
  const published = await request(db, 'public', 'POST', { kind: 'homebrews', recordId })
  assert.equal(published.statusCode, 201)
  assert.equal(publicRows.size, 1)
  const snapshot = publicRows.get(published.body._id)
  assert.equal(snapshot.owner, undefined)
  assert.equal(snapshot.inviteHash, undefined)
  assert.deepEqual(snapshot.data, data)
  privateRows.get(recordId).data.desc = 'Nova versão privada'
  await request(db, 'public', 'POST', { kind: 'homebrews', recordId })
  assert.equal(publicRows.size, 1)
  assert.equal(snapshot.data.desc, data.desc)
})

test('modelos de objetos, rituais, dinheiro e ameaças podem ser copiados sem vínculos pessoais', async () => {
  const { db, publicRows } = memory()
  const agent = JSON.parse(readFileSync(new URL('../examples/agent.json', import.meta.url)))
  delete agent.class
  agent.habilities['atained-objects'] = ['e'.repeat(24)]
  agent.habilities.money = ['f'.repeat(24)]
  agent.habilities['money-balances'] = { ['f'.repeat(24)]: 10 }
  const examples = [
    ['objects', { caractheristics: { name: 'Lanterna', desc: 'Ilumina', age: 'Nova', formation: 'Metal' },
      atributes: { status: 'Intacta', benefits: { desc: 'Iluminação', status: 'Ativo' } } }],
    ['money', { name: 'Crédito', desc: 'Moeda de exemplo' }],
    ['homebrews', { name: 'Ritual', desc: 'Descrição', category: 'ritual' }],
    ['threats', agent],
  ]
  for (const [index, [kind, data]] of examples.entries()) {
    const _id = index.toString(16).padStart(24, '0')
    publicRows.set(_id, { _id, kind, data })
    const copied = await request(db, `public/${_id}/copy`, 'POST')
    assert.equal(copied.statusCode, 201)
    assert.equal(copied.body.kind, kind)
    if (kind === 'threats') {
      assert.deepEqual(copied.body.data.habilities['atained-objects'], [])
      assert.deepEqual(copied.body.data.habilities.money, [])
      assert.equal(copied.body.data.habilities['money-balances'], undefined)
    }
  }
})
