import { layoutClipPoints, pointAtProgress, routeClipDrawAmount, sampleTrack } from './routeClipMotion'

describe('routeClipMotion', () => {
  it('muestrea el trazado y conserva el inicio y el final', () => {
    const points = Array.from({ length: 10 }, (_, i) => ({
      latitude: i,
      longitude: i * 2,
      orderIndex: i,
    }))
    const sampled = sampleTrack(points, 4)
    expect(sampled).toHaveLength(4)
    expect(sampled[0]?.latitude).toBe(0)
    expect(sampled[3]?.latitude).toBe(9)
  })

  it('encaja el trazado dentro del recuadro', () => {
    const laid = layoutClipPoints(
      [
        { latitude: 0, longitude: 0, orderIndex: 0 },
        { latitude: 1, longitude: 2, orderIndex: 1 },
      ],
      100,
      200,
      { left: 10, top: 20, right: 10, bottom: 30 }
    )
    expect(laid).toEqual([
      { x: 10, y: 170 },
      { x: 90, y: 20 },
    ])
  })

  it('dibuja el trazo a mitad del clip y lo deja completo al final', () => {
    expect(routeClipDrawAmount(0)).toBe(0)
    expect(routeClipDrawAmount(0.47)).toBeGreaterThan(0.4)
    expect(routeClipDrawAmount(0.47)).toBeLessThan(0.6)
    expect(routeClipDrawAmount(1)).toBe(1)
  })

  it('sigue la cabeza del trazo', () => {
    const head = pointAtProgress(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      0.5
    )
    expect(head.x).toBe(50)
    expect(head.y).toBe(0)
  })
})
