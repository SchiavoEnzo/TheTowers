import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { architectDatabase } from '../test-support/architect-database.js'
import { ARIA_ADMIN_ID, isAriaAdmin } from '../aria/policy.js'
import * as aria from '../aria/service.js'
import { parseResource } from '../aria/schemas.js'
import { imageVariants } from '../aria/media.js'
import { dispatch } from '../routes/index.js'
import { getProfile } from '../services/profile.service.js'

const owner = ARIA_ADMIN_ID, other = 'b'.repeat(24)
const save = (db, type, data, previous) => aria.saveResource(db, owner, type, { data, reason: 'Revisão de teste' }, previous?._id, previous?.revision)
async function fixture() { const f = architectDatabase(); await aria.initialize(f.db, owner); return { ...f, entity: structuredClone(f.state.aria_entities.find((e) => e.data.kind === 'character')) } }

test('somente o ID aprovado administra o arquivo; renomear o perfil não concede capacidades', async () => {
  assert.equal(isAriaAdmin(owner), true); assert.equal(isAriaAdmin(other), false)
  const db = { collection: () => ({ findOne: async () => ({ profile: { name: 'Enzo Schiavo' }, email: 'enzo238@exemplo.test' }) }) }
  assert.deepEqual((await getProfile(db, other)).capabilities, [])
  assert.deepEqual((await getProfile(db, owner)).capabilities, ['aria:admin'])
  const f = await fixture(), before = structuredClone(f.state)
  for (const parts of [['bootstrap'], ['entities'], ['entities', f.entity._id], ['entities', 'id-invalido'], ['entities', f.entity._id, 'revisions'], ['entities', f.entity._id, 'review'], ['media', f.entity._id, 'file'], ['revisions', f.entity.currentRevisionId], ['initialize']]) {
    const method = parts[0] === 'initialize' ? 'POST' : 'GET'
    await assert.rejects(dispatch(f.db, ['aria', ...parts], { method, query: {}, headers: {}, body: {} }, {}, { user: other }), { status: 404 })
  }
  for (const type of ['entities', 'chapters', 'facts', 'relations', 'media']) {
    await assert.rejects(aria.listResources(f.db, other, type), { status: 404 })
    await assert.rejects(aria.saveResource(f.db, other, type, { data: {} }), { status: 404 })
    await assert.rejects(aria.restore(f.db, other, type, f.entity._id, f.entity.currentRevisionId, 0), { status: 404 })
  }
  assert.deepEqual(f.state, before)
})
test('inicialização preserva somente os cinco nomes determinados, é idempotente e não exige ficha mecânica', async () => {
  const f = await fixture(); await aria.initialize(f.db, owner)
  assert.equal(f.state.aria_entities.length, 5); assert.equal(f.state.aria_revisions.length, 5)
  assert.deepEqual(f.state.aria_entities.map((r) => r.data.title), ['The Towers', 'Ária', 'Terras Molhadas', 'A penúltima dívida', 'Promethia Djanavan'])
  assert.ok(f.state.aria_entities.every((r) => r.data.summary === '' && r.data.coverId === null))
  assert.equal(f.entity.data.recordRef, null)
  assert.ok(f.state.aria_revisions.every((r) => f.state.aria_entities.some((e) => e._id === r.resourceId)))
  const otherFile = architectDatabase()
  await save(otherFile.db, 'entities', { kind: 'article', title: 'Cadastro manual anterior' })
  assert.equal((await aria.bootstrap(otherFile.db, owner)).initialized, false)
  assert.equal((await aria.bootstrap(f.db, owner)).initialized, true)
})
test('If-Match impede sobrescrita concorrente e restauração preserva histórico e publicação', async () => {
  const f = await fixture(), first = f.entity
  const updated = await save(f.db, 'entities', { ...first.data, summary: 'Uma anotação autoral.' }, first)
  await assert.rejects(save(f.db, 'entities', { ...first.data, summary: 'Gravação desatualizada.' }, first), { status: 412 })
  await assert.rejects(aria.saveResource(f.db, owner, 'entities', { data: updated.data }, updated._id), { status: 428 })
  const review = await aria.publicationReview(f.db, owner, 'entities', first._id)
  const published = await aria.publication(f.db, owner, 'entities', first._id, updated.revision, 'Aprovar anotação', false, review.signature)
  const recovered = await aria.restore(f.db, owner, 'entities', first._id, first.currentRevisionId, published.revision)
  assert.equal(recovered.data.summary, ''); assert.equal(recovered.published.revisionId, published.published.revisionId)
  assert.equal((await aria.readResource(f.db, owner, 'entities', first._id, 'published')).data.summary, 'Uma anotação autoral.')
  assert.equal((await aria.revisions(f.db, owner, 'entities', first._id)).items.length, 4)
})
test('publicação fixa capítulos e fatos e recusa mudanças posteriores à revisão', async () => {
  const f = await fixture(), parent = f.entity
  let chapter = await save(f.db, 'chapters', { entityId: parent._id, title: 'Capítulo', blocks: [{ id: 'p', type: 'paragraph', content: [{ text: 'Texto aprovado' }] }] })
  const fact = await save(f.db, 'facts', { entityId: parent._id, title: 'Afirmação', statement: 'Um testemunho.', status: 'PROPOSED', perspective: 'testimony' })
  const oldReview = await aria.publicationReview(f.db, owner, 'entities', parent._id)
  chapter = await save(f.db, 'chapters', { ...chapter.data, title: 'Outro título' }, chapter)
  await assert.rejects(aria.publication(f.db, owner, 'entities', parent._id, parent.revision, 'Aprovar', false, oldReview.signature), { status: 412 })
  const review = await aria.publicationReview(f.db, owner, 'entities', parent._id)
  await aria.publication(f.db, owner, 'entities', parent._id, parent.revision, 'Aprovar', false, review.signature)
  chapter = await save(f.db, 'chapters', { ...chapter.data, blocks: [{ id: 'p', type: 'paragraph', content: [{ text: 'Novo rascunho' }] }] }, chapter)
  await save(f.db, 'facts', { ...fact.data, status: 'CONFIRMED' }, fact)
  const published = await aria.readResource(f.db, owner, 'entities', parent._id, 'published')
  const savedChapter = await aria.readRevision(f.db, owner, published.published.chapters[0].revisionId)
  const savedFact = await aria.readRevision(f.db, owner, published.published.facts[0].revisionId)
  assert.equal(savedChapter.data.blocks[0].content[0].text, 'Texto aprovado'); assert.equal(savedFact.data.status, 'PROPOSED')
  assert.equal((await aria.readResource(f.db, owner, 'chapters', chapter._id)).data.blocks[0].content[0].text, 'Novo rascunho')
})
test('referências, ciclos, blocos desconhecidos e conteúdos excessivos são recusados sem gravação parcial', async () => {
  const f = await fixture(), entity = f.entity, before = f.state.aria_revisions.length
  await assert.rejects(save(f.db, 'entities', { ...entity.data, parentId: entity._id }, entity), { status: 422 })
  await assert.rejects(save(f.db, 'chapters', { entityId: entity._id, title: 'Inválido', blocks: [{ id: 'x', type: 'image', assetId: 'a'.repeat(24) }] }), { status: 404 })
  assert.throws(() => parseResource('chapters', { entityId: entity._id, title: 'HTML', blocks: [{ id: 'x', type: 'html', html: '<script>alert(1)</script>' }] }))
  assert.throws(() => parseResource('entities', { kind: 'article', title: 'Grande', summary: 'a'.repeat(90000) }), { status: 413 })
  assert.equal(f.state.aria_revisions.length, before)
  const cycle = await save(f.db, 'entities', { kind: 'territory', title: 'A', parentId: entity._id })
  await assert.rejects(save(f.db, 'entities', { ...entity.data, parentId: cycle._id }, entity), { status: 422 })
})
test('imagens são decodificadas e convertidas; formatos ativos, falsos e excessivos não são aceitos', async () => {
  const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#992233' } }).png().toBuffer()
  const result = await imageVariants(png)
  assert.equal((await sharp(result.image).metadata()).format, 'webp'); assert.equal((await sharp(result.thumbnail).metadata()).width, 10)
  await assert.rejects(imageVariants(Buffer.from('<svg><script>alert(1)</script></svg>')), { status: 422 })
  await assert.rejects(imageVariants(Buffer.from([255, 216, 255, 0, 0])), { status: 422 })
  await assert.rejects(imageVariants(Buffer.alloc(2 * 1024 * 1024 + 1)), { status: 413 })
})

test('seleção múltipla combina categorias, preserva paginação e não expõe entidades de outro proprietário', async () => {
  const f = await fixture()
  await save(f.db, 'entities', { kind: 'article', title: 'Outro artigo' })
  f.state.aria_entities.push({ ...structuredClone(f.entity), _id: 'f'.repeat(24), owner: other })
  const query = { kinds: 'kingdom,character', limit: 1 }
  const first = await aria.listResources(f.db, owner, 'entities', query)
  const second = await aria.listResources(f.db, owner, 'entities', { ...query, before: first.nextCursor })
  const combined = [...first.items, ...second.items]
  assert.equal(first.hasMore, true); assert.equal(second.hasMore, false)
  assert.deepEqual(new Set(combined.map((r) => r.data.kind)), new Set(['kingdom', 'character']))
  assert.equal(new Set(combined.map((r) => r._id)).size, 2)
  assert.ok(combined.every((r) => r._id !== 'f'.repeat(24)))
  assert.equal((await aria.listResources(f.db, owner, 'entities', { kinds: '' })).items.length, 0)
  assert.equal((await aria.listResources(f.db, owner, 'entities')).items.length, 6)
  assert.equal((await aria.listResources(f.db, owner, 'entities', { kind: 'character' })).items.length, 1)
  await assert.rejects(aria.listResources(f.db, owner, 'entities', { kinds: 'character,invalid' }), { name: 'ZodError' })
  await assert.rejects(aria.listResources(f.db, owner, 'entities', { kinds: { $ne: 'character' } }), { name: 'ZodError' })
})

test('datas fictícias de criação e acontecimento são independentes e preservadas nas revisões', async () => {
  const f = await fixture(), original = f.entity
  const legacy = { ...original.data, fictionalDate: 'Ano 19 da Era de Teste' }; delete legacy.fictionalCreationDate
  assert.equal(parseResource('entities', legacy).fictionalCreationDate, '')
  const saved = await save(f.db, 'entities', { ...legacy, fictionalCreationDate: 'Antes do Ano 7, aproximadamente' }, original)
  assert.equal(saved.data.fictionalCreationDate, 'Antes do Ano 7, aproximadamente')
  assert.equal(saved.data.fictionalDate, legacy.fictionalDate)
  assert.deepEqual(saved.createdAt, original.createdAt)
  const review = await aria.publicationReview(f.db, owner, 'entities', saved._id)
  const published = await aria.publication(f.db, owner, 'entities', saved._id, saved.revision, 'Aprovar datas do teste', false, review.signature)
  await save(f.db, 'entities', { ...published.data, fictionalCreationDate: '' }, published)
  const fixed = await aria.readResource(f.db, owner, 'entities', saved._id, 'published')
  assert.equal(fixed.data.fictionalCreationDate, 'Antes do Ano 7, aproximadamente')
  assert.equal(fixed.data.fictionalDate, legacy.fictionalDate)
  assert.equal((await aria.readResource(f.db, owner, 'entities', saved._id)).data.fictionalDate, legacy.fictionalDate)
  assert.throws(() => parseResource('entities', { ...legacy, fictionalCreationDate: 'a'.repeat(301) }))
})
