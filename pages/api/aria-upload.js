import { z } from 'zod'
import { database } from '../../database/connection.js'
import { actor } from '../../services/auth.service.js'
import { requireAriaAdmin } from '../../aria/policy.js'
import { attachImage, MAX_IMAGE_BYTES } from '../../aria/media.js'
import { requestRevision } from '../../utils/revision.js'
import { fail, handleApiError } from '../../utils/errors.js'
import { rateLimit } from '../../architect/store.js'

export const config = { api: { bodyParser: false } }
export const maxDuration = 60
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  try {
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); fail(405, 'Método indisponível') }
    const db = await database(), { user } = await actor(db, req)
    requireAriaAdmin(user)
    await rateLimit(db, `aria:upload:${user}`, 30)
    const id = z.string().regex(/^[a-f0-9]{24}$/).parse(req.query.id), revision = requestRevision(req)
    if (Number(req.headers['content-length']) > MAX_IMAGE_BYTES) fail(413, 'Envie uma imagem de até 2 MiB.')
    const chunks = []; let size = 0
    for await (const chunk of req) {
      size += chunk.length; if (size > MAX_IMAGE_BYTES) fail(413, 'Envie uma imagem de até 2 MiB.')
      chunks.push(chunk)
    }
    return res.json(await attachImage(db, user, id, revision, Buffer.concat(chunks)))
  } catch (error) { if (req.aborted || res.destroyed) return; return handleApiError(error, res) }
}
