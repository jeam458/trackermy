import { detectRideJumps, type JumpSample } from './rideJumpDetection'

function sample(
  latitude: number,
  altitude: number | null,
  speed: number | null,
  timeMs: number,
): JumpSample {
  return {
    latitude,
    longitude: -77.0428,
    altitude,
    speed,
    timestamp: new Date(timeMs),
  }
}

/** ~metros de latitud hacia el norte desde -12.0464 */
function latNorth(meters: number): number {
  return -12.0464 + meters / 111_320
}

describe('detectRideJumps', () => {
  it('cuenta un vuelo de unos 15 m con cresta de altitud', () => {
    const jumps = detectRideJumps([
      sample(latNorth(0), 100, 8, 0),
      sample(latNorth(7.5), 101.2, 8, 800),
      sample(latNorth(15), 100.1, 7.5, 1600),
    ])
    expect(jumps).toHaveLength(1)
    expect(jumps[0]!.distance).toBeGreaterThan(10)
    expect(jumps[0]!.distance).toBeLessThan(20)
    expect(jumps[0]!.height).toBeGreaterThan(0.8)
  })

  it('no marca como salto un tramo plano a velocidad constante', () => {
    const jumps = detectRideJumps([
      sample(latNorth(0), 100, 8, 0),
      sample(latNorth(7.5), 100, 8, 800),
      sample(latNorth(15), 100, 8, 1600),
    ])
    expect(jumps).toHaveLength(0)
  })

  it('cuenta un vuelo de unos 12 m si la velocidad cae en el aire y vuelve al aterrizar', () => {
    const jumps = detectRideJumps([
      sample(latNorth(0), null, 8, 0),
      sample(latNorth(6), null, 1, 600),
      sample(latNorth(12), null, 7, 1200),
    ])
    expect(jumps).toHaveLength(1)
    expect(jumps[0]!.distance).toBeGreaterThan(8)
  })

  it('cuenta un salto de unos 3 m si el punto del medio sube y vuelve a bajar', () => {
    const jumps = detectRideJumps([
      sample(latNorth(0), 100, 5, 0),
      sample(latNorth(1.6), 100.9, 4.5, 400),
      sample(latNorth(3.4), 100.05, 5, 800),
    ])
    expect(jumps).toHaveLength(1)
    expect(jumps[0]!.distance).toBeGreaterThan(3)
    expect(jumps[0]!.distance).toBeLessThan(5)
    expect(jumps[0]!.severity).toBe('light')
  })

  it('cuenta un salto de unos 5 m con la misma cresta de altitud', () => {
    const jumps = detectRideJumps([
      sample(latNorth(0), 100, 6, 0),
      sample(latNorth(2.5), 101, 5.5, 500),
      sample(latNorth(5.2), 100.1, 6, 1000),
    ])
    expect(jumps).toHaveLength(1)
    expect(jumps[0]!.distance).toBeGreaterThan(4)
    expect(jumps[0]!.distance).toBeLessThan(8)
  })

  it('no marca 4 m de rodada plana como salto corto', () => {
    const jumps = detectRideJumps([
      sample(latNorth(0), 100, 5, 0),
      sample(latNorth(2), 100, 5, 400),
      sample(latNorth(4.2), 100, 5, 800),
    ])
    expect(jumps).toHaveLength(0)
  })

  it('no cuenta una frenada que termina casi detenida', () => {
    const jumps = detectRideJumps([
      sample(latNorth(0), 100, 8, 0),
      sample(latNorth(6), 100, 2, 800),
      sample(latNorth(12), 100, 0.4, 1600),
    ])
    expect(jumps).toHaveLength(0)
  })
})
