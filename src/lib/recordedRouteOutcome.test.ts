import { classifyPublishedRouteRecording } from './recordedRouteOutcome'

describe('classifyPublishedRouteRecording', () => {
  const path = [
    { latitude: 0, longitude: 0 },
    { latitude: 0.01, longitude: 0 },
  ]

  it('marca caída como free_ride (sin ranking)', () => {
    const out = classifyPublishedRouteRecording(
      [
        { latitude: 0, longitude: 0 },
        { latitude: 0.005, longitude: 0 },
      ],
      path,
      {
        offRouteFlag: false,
        neverCrossedStartGate: false,
        fallAborted: true,
      }
    )
    expect(out.kind).toBe('free_ride')
    if (out.kind === 'free_ride') {
      expect(out.reason).toBe('fall')
      expect(out.coverage01).toEqual(expect.any(Number))
    }
  })
})
