import { resolveNearbyRouteForArm } from './resolveNearbyRouteForArm'

const routes = [
  {
    id: 'yunca',
    name: 'Yuncaypata',
    startCoord: [-13.52, -71.97] as [number, number],
  },
  {
    id: 'lomada',
    name: 'Lomada',
    startCoord: [-13.53, -71.98] as [number, number],
  },
]

describe('resolveNearbyRouteForArm', () => {
  it('engancha la ruta cuyo partidor está en zona de armado', () => {
    const hit = resolveNearbyRouteForArm({
      latitude: -13.52005,
      longitude: -71.97005,
      accuracyM: 8,
      routes,
    })
    expect(hit?.id).toBe('yunca')
    expect(hit?.name).toBe('Yuncaypata')
  })

  it('si ninguna está cerca, no elige (ruta libre)', () => {
    const hit = resolveNearbyRouteForArm({
      latitude: -13.6,
      longitude: -72.1,
      accuracyM: 10,
      routes,
    })
    expect(hit).toBeNull()
  })

  it('con dos partidores cerca, elige el más cercano sin pedir confirmación', () => {
    const closePair = [
      {
        id: 'a',
        name: 'A',
        startCoord: [-13.52, -71.97] as [number, number],
      },
      {
        id: 'b',
        name: 'B',
        // ~20 m al este de A (aprox)
        startCoord: [-13.52, -71.9698] as [number, number],
      },
    ]
    const hit = resolveNearbyRouteForArm({
      latitude: -13.52,
      longitude: -71.97,
      accuracyM: 12,
      routes: closePair,
    })
    expect(hit?.id).toBe('a')
  })

  it('sin rutas candidatas no falla', () => {
    expect(
      resolveNearbyRouteForArm({
        latitude: -13.52,
        longitude: -71.97,
        accuracyM: 8,
        routes: [],
      })
    ).toBeNull()
  })
})
