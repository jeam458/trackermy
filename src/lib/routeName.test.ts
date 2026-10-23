import {
  groupRoutesByName,
  normalizeRouteName,
  routeNamesMatch,
  suggestKeeperRoute,
} from './routeName'

describe('nombre de ruta', () => {
  it('trata igual mayúsculas y espacios', () => {
    expect(normalizeRouteName('  Yuncaypata  ')).toBe('yuncaypata')
    expect(routeNamesMatch('Yuncaypata', 'yuncaypata')).toBe(true)
    expect(routeNamesMatch('Yunca Ypata', 'yuncaypata')).toBe(false)
  })

  it('agrupa solo los nombres repetidos del creador', () => {
    const groups = groupRoutesByName([
      { id: 'a', name: 'Yuncaypata' },
      { id: 'b', name: 'yuncaypata' },
      { id: 'c', name: 'Sacsayhuamán' },
    ])
    expect(groups).toEqual([
      [
        { id: 'a', name: 'Yuncaypata' },
        { id: 'b', name: 'yuncaypata' },
      ],
    ])
  })

  it('sugiere quedarse con el trazado más completo', () => {
    const keeper = suggestKeeperRoute([
      { id: 'corto', trackPoints: [{}, {}], distanceKm: 0.2, elevationGainM: 10 },
      { id: 'completo', trackPoints: Array.from({ length: 40 }), distanceKm: 2.4, elevationGainM: 180 },
    ])
    expect(keeper?.id).toBe('completo')
  })
})
