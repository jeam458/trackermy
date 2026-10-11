import { formatRideDuration } from './formatRideDuration'
import {
  computeLiveTrackTelemetry,
  projectOntoTrackVector,
  trackDistanceMeters,
} from './gpsVectorPathSmooth'

describe('formatRideDuration', () => {
  it('muestra horas siempre para no confundir minutos con horas', () => {
    expect(formatRideDuration(465)).toBe('0:07:45.000')
    expect(formatRideDuration(465.123)).toBe('0:07:45.123')
    expect(formatRideDuration(3661.5)).toBe('1:01:01.500')
  })
})

describe('gpsVectorPathSmooth', () => {
  it('proyecta ruido lateral sobre el rumbo norte', () => {
    const last = { latitude: 0, longitude: 0 }
    const candidate = { latitude: 10 / 111_320, longitude: 5 / 111_320 }
    const out = projectOntoTrackVector(last, candidate, 0)
    expect(out.applied).toBe(true)
    expect(Math.abs(out.longitude)).toBeLessThan(Math.abs(candidate.longitude))
    expect(out.latitude).toBeGreaterThan(0)
  })

  it('calcula distancia y pendiente', () => {
    const points = [
      { latitude: 0, longitude: 0, altitude: 100 },
      { latitude: 0.001, longitude: 0, altitude: 90 },
    ]
    expect(trackDistanceMeters(points)).toBeGreaterThan(50)
    const t = computeLiveTrackTelemetry(points, { gradeLookbackM: 200 })
    expect(t.gradePct).not.toBeNull()
    expect((t.gradePct ?? 0) < 0).toBe(true)
  })
})
