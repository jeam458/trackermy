import { gradeToPitchDeg } from '@/components/routes/terrain/ReplayCyclistMarker'

describe('gradeToPitchDeg', () => {
  it('inclina hacia arriba en subida', () => {
    expect(gradeToPitchDeg(10)).toBeLessThan(0)
  })
  it('inclina hacia abajo en bajada', () => {
    expect(gradeToPitchDeg(-10)).toBeGreaterThan(0)
  })
  it('plano sin inclinación', () => {
    expect(gradeToPitchDeg(0)).toBe(0)
    expect(gradeToPitchDeg(null)).toBe(0)
  })
})
