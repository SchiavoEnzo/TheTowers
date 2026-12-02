import { fail } from '../utils/errors.js'

export const characterKinds = ['beings', 'agents', 'threats']
export const derivedResources = { shield: ['defense', 1.75], dp: ['sanity', 2] }
export const existenceLimit = 10

export function applyCharacterRules(data, submittedAttributes = data.atributes) {
  const attributes = { ...data.atributes }
  for (const [key, [base, multiplier]] of Object.entries(derivedResources)) {
    const maximum = attributes[base] * multiplier
    if (!Number.isFinite(maximum)) fail(422, 'Defesa ou Sanidade fora do intervalo para calcular os recursos.')
    attributes[key] = maximum
    attributes[`current-${key}`] = Math.min(submittedAttributes[`current-${key}`] ?? maximum, maximum)
  }
  const naturals = { ...data.habilities.naturals }
  naturals.existance = Math.min(naturals.existance, existenceLimit)
  return { ...data, atributes: attributes, habilities: { ...data.habilities, naturals } }
}
