import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Writable } from 'node:stream'
import { MongoClient } from 'mongodb'
import sharp from 'sharp'
import { ARIA_ADMIN_ID } from '../aria/policy.js'
import * as aria from '../aria/service.js'
import { attachImage, sendImage } from '../aria/media.js'

// Explicit opt-in; every collection is redirected to a fresh, guarded prefix.
assert.ok(process.env.MONGODB_URI && process.env.MONGODB_DB, 'Configure o Atlas no ambiente do backend.')
const prefix = 'ariacheck_' + randomUUID().replaceAll('-', '') + '_'
const allowed = new Set(['aria_entities', 'aria_chapters', 'aria_facts', 'aria_relations', 'aria_media', 'aria_revisions', 'aria_audit', 'aria_files.files', 'aria_files.chunks'])
const client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, maxPoolSize: 5 })
const passed = []
let target
try {
  await client.connect(); target = client.db(process.env.MONGODB_DB)
  const db = new Proxy(target, { get(original, key) {
    if (key === 'collection') return (name, ...args) => { assert.ok(allowed.has(name)); return original.collection(prefix + name, ...args) }
    if (key === 'client') return client
    const value = Reflect.get(original, key, original); return typeof value === 'function' ? value.bind(original) : value
  } })
  const user = ARIA_ADMIN_ID, save = (type, data, row) => aria.saveResource(db, user, type, { data, reason: 'Verificação isolada' }, row?._id, row?.revision)
  await aria.initialize(db, user); await aria.initialize(db, user)
  assert.equal((await aria.listResources(db, user, 'entities')).items.length, 5); passed.push('inicialização idempotente e índices')
  await assert.rejects(aria.bootstrap(db, 'b'.repeat(24)), { status: 404 }); passed.push('isolamento do administrador')
  let entity = await save('entities', { kind: 'document', title: 'Teste temporário de integridade' })
  let chapter = await save('chapters', { entityId: entity._id, title: 'Texto original', blocks: [{ id: 'p', type: 'paragraph', content: [{ text: 'Versão aprovada.' }] }] })
  const edits = await Promise.allSettled(['Edição A', 'Edição B'].map((title) => save('chapters', { ...chapter.data, title }, chapter)))
  assert.equal(edits.filter((r) => r.status === 'fulfilled').length, 1); assert.equal(edits.find((r) => r.status === 'rejected').reason.status, 412)
  chapter = await aria.readResource(db, user, 'chapters', chapter._id); passed.push('duas gravações concorrentes e precondição de revisão')
  let asset = await save('media', { title: 'Imagem temporária', alt: 'Amostra gerada exclusivamente para o teste' })
  const png = (background) => sharp({ create: { width: 12, height: 12, channels: 3, background } }).png().toBuffer()
  const originalPng = await png('#aa2139')
  asset = await attachImage(db, user, asset._id, asset.revision, originalPng)
  const oldFile = asset.file.image, oldRevision = asset.currentRevisionId
  entity = await save('entities', { ...entity.data, coverId: asset._id }, entity)
  const review = await aria.publicationReview(db, user, 'entities', entity._id)
  entity = await aria.publication(db, user, 'entities', entity._id, entity.revision, 'Aprovação de teste', false, review.signature)
  asset = await attachImage(db, user, asset._id, asset.revision, await png('#114477'))
  assert.notEqual(asset.file.image, oldFile)
  const saved = await aria.readRevision(db, user, oldRevision); assert.equal(saved.file.image, oldFile)
  const binary = [], response = new Writable({ write(chunk, _encoding, callback) { binary.push(chunk); callback() } }); response.setHeader = () => {}
  await sendImage(db, user, asset._id, 'image', response, oldRevision)
  assert.equal((await sharp(Buffer.concat(binary)).metadata()).format, 'webp')
  const originals = [], download = new Writable({ write(chunk, _encoding, callback) { originals.push(chunk); callback() } }); download.setHeader = () => {}
  await sendImage(db, user, asset._id, 'original', download, oldRevision)
  assert.deepEqual(Buffer.concat(originals), originalPng)
  assert.equal((await aria.mediaUsage(db, user, asset._id)).unreferenced, false); passed.push('GridFS, miniaturas e preservação de arquivos históricos')
  const publishedChapter = entity.published.chapters[0].revisionId
  await save('chapters', { ...chapter.data, blocks: [{ id: 'p', type: 'paragraph', content: [{ text: 'Novo rascunho.' }] }] }, chapter)
  assert.equal((await aria.readRevision(db, user, publishedChapter)).data.blocks[0].content[0].text, 'Versão aprovada.')
  const first = (await aria.revisions(db, user, 'entities', entity._id)).items.at(-1)
  entity = await aria.restore(db, user, 'entities', entity._id, first._id, entity.revision)
  assert.ok(entity.published); assert.equal(entity.data.coverId, null); passed.push('publicação imutável e restauração sem perda de histórico')
  console.log(JSON.stringify({ passed }, null, 2))
} finally {
  if (target) {
    const rows = await target.listCollections({ name: { $regex: '^' + prefix } }, { nameOnly: true }).toArray()
    for (const row of rows) { assert.ok(row.name.startsWith(prefix) && prefix.length > 35); await target.collection(row.name).drop() }
    const remaining = await target.listCollections({ name: { $regex: '^' + prefix } }, { nameOnly: true }).toArray(); assert.equal(remaining.length, 0)
    console.log(JSON.stringify({ temporaryCollectionsRemoved: rows.length, remaining: remaining.length }))
  }
  await client.close()
}
