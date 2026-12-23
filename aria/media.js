import { GridFSBucket, ObjectId } from 'mongodb'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { requireAriaAdmin } from './policy.js'
import { requireResource } from './service.js'
import { requireRevision, checkRevision, revisionConflict } from '../utils/revision.js'
import { fail } from '../utils/errors.js'

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024
export async function imageVariants(buffer) {
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) fail(413, 'Envie uma imagem de até 2 MiB.')
  const png = buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  const jpg = buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255
  const webp = buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
  if (!png && !jpg && !webp) fail(422, 'São permitidas imagens PNG, JPEG ou WebP. SVG, HTML e outros arquivos não são aceitos.')
  try {
    const { default: sharp } = await import('sharp')
    const source = sharp(buffer, { limitInputPixels: 16000000, animated: false, failOn: 'error' })
    const info = await source.metadata()
    if ((info.pages ?? 1) !== 1) fail(422, 'Envie uma imagem estática.')
    return { width: info.width, height: info.height,
      original: buffer, originalMime: png ? 'image/png' : jpg ? 'image/jpeg' : 'image/webp',
      image: await source.clone().rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toBuffer(),
      thumbnail: await source.clone().rotate().resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer() }
  } catch (error) { if (error.status) throw error; fail(422, 'Não foi possível validar a imagem ou suas dimensões.') }
}
const bucket = (db) => new GridFSBucket(db, { bucketName: 'aria_files' })
export async function attachImage(db, user, key, expected, buffer) {
  requireAriaAdmin(user); requireRevision(expected)
  const row = await requireResource(db, user, 'media', key); checkRevision(row, expected)
  const variants = await imageVariants(buffer), store = bucket(db), uploaded = []
  try {
    for (const variant of ['image', 'thumbnail', 'original']) {
      const mime = variant === 'original' ? variants.originalMime : 'image/webp'
      const stream = store.openUploadStream(`${key}-${variant}.${mime.split('/')[1]}`, { metadata: { owner: user, assetId: key, variant, mime } })
      uploaded.push(stream.id)
      await pipeline(Readable.from([variants[variant]]), stream)
    }
    // Only publish the references after both variants are fully stored. No file ID is accepted from the client.
    return await db.client.withSession((session) => session.withTransaction(async () => {
      const current = await requireResource(db, user, 'media', key, session); checkRevision(current, expected)
      const file = { image: uploaded[0].toString(), thumbnail: uploaded[1].toString(), mime: 'image/webp',
        original: uploaded[2].toString(), originalMime: variants.originalMime, originalBytes: buffer.length,
        width: variants.width, height: variants.height, bytes: variants.image.length }
      const revisionId = new ObjectId().toString(), revision = current.revision + 1, now = new Date()
      const result = await db.collection('aria_media').updateOne({ _id: key, owner: user, revision: expected },
        { $set: { file, revision, currentRevisionId: revisionId, updatedAt: now } }, { session })
      if (!result.matchedCount) revisionConflict()
      await db.collection('aria_revisions').insertOne({ _id: revisionId, owner: user, resourceType: 'media', resourceId: key,
        number: revision, data: current.data, file, reason: 'Arquivo validado e variantes geradas', createdAt: now }, { session })
      await db.collection('aria_audit').insertOne({ _id: new ObjectId().toString(), user, resourceType: 'media', resourceId: key,
        revision, reason: 'Enviar imagem', createdAt: now }, { session })
      return { ...current, file, revision, currentRevisionId: revisionId, updatedAt: now }
    }))
  } catch (error) {
    // Preserve ambiguous uploads: deleting after an unknown commit could corrupt a historical revision.
    // Cleanup is an explicit administrative maintenance action after checking all revision references.
    throw error
  }
}
export async function sendImage(db, user, key, variant, res, revisionId) {
  const row = await requireResource(db, user, 'media', key)
  let file = row.file
  if (revisionId) {
    const saved = await db.collection('aria_revisions').findOne({ _id: revisionId, owner: user, resourceType: 'media', resourceId: key })
    if (!saved) fail(404, 'Arquivo indisponível')
    file = saved.file
  }
  const selected = ['thumbnail', 'original'].includes(variant) ? variant : 'image'
  if (!file?.[selected]) fail(404, 'Arquivo indisponível')
  const mime = selected === 'original' ? file.originalMime : 'image/webp'
  res.setHeader('Content-Type', mime); res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Disposition', selected === 'original' ? `attachment; filename="aria-original.${mime.split('/')[1]}"` : 'inline; filename="aria.webp"')
  try { await pipeline(bucket(db).openDownloadStream(new ObjectId(file[selected])), res) }
  catch (error) { if (res.destroyed || res.writableEnded || error.code === 'ERR_STREAM_PREMATURE_CLOSE') return; throw error }
}
