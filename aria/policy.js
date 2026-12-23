import { fail } from '../utils/errors.js'

// Explicit owner-approved binding: Enzo Schiavo (enzo238). Profile names never grant access.
export const ARIA_ADMIN_ID = '6af763cd4c6addf536908684'
export const isAriaAdmin = (user) => user === ARIA_ADMIN_ID
export function requireAriaAdmin(user) {
  if (!isAriaAdmin(user)) fail(404, 'Recurso indisponível')
}
