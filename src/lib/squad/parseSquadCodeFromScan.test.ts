import { normalizeSquadCode, parseSquadCodeFromScan } from './parseSquadCodeFromScan'

describe('parseSquadCodeFromScan', () => {
  it('acepta código plano de 6 caracteres', () => {
    expect(parseSquadCodeFromScan('abc234')).toBe('ABC234')
  })

  it('extrae squad de URL absoluta', () => {
    expect(
      parseSquadCodeFromScan('http://localhost:3000/dashboard/routes/record?squad=XYZ789'),
    ).toBe('XYZ789')
  })

  it('extrae squad de path relativo con query', () => {
    expect(parseSquadCodeFromScan('/dashboard/routes/record?squad=qrs567')).toBe('QRS567')
  })

  it('rechaza payload inválido', () => {
    expect(parseSquadCodeFromScan('hola-mundo')).toBeNull()
    expect(parseSquadCodeFromScan('')).toBeNull()
  })
})

describe('normalizeSquadCode', () => {
  it('filtra caracteres inválidos y recorta a 6', () => {
    expect(normalizeSquadCode(' ab-c234xy ')).toBe('ABC234')
  })
})
