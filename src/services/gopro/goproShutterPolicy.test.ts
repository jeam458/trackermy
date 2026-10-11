import { shouldGoProShutterBeActive } from './goproShutterPolicy'

describe('shouldGoProShutterBeActive', () => {
  it('ruta libre: REC al arrancar GPS', () => {
    expect(
      shouldGoProShutterBeActive({
        gpsRecording: true,
        gpsPaused: false,
        startGateCrossed: false,
        hasPublishedGates: false,
      }),
    ).toBe(true)
  })

  it('ruta publicada: espera el start gate', () => {
    expect(
      shouldGoProShutterBeActive({
        gpsRecording: true,
        gpsPaused: false,
        startGateCrossed: false,
        hasPublishedGates: true,
      }),
    ).toBe(false)
  })

  it('ruta publicada: REC al cruzar partida', () => {
    expect(
      shouldGoProShutterBeActive({
        gpsRecording: true,
        gpsPaused: false,
        startGateCrossed: true,
        hasPublishedGates: true,
      }),
    ).toBe(true)
  })

  it('pausa GPS apaga el obturador', () => {
    expect(
      shouldGoProShutterBeActive({
        gpsRecording: true,
        gpsPaused: true,
        startGateCrossed: true,
        hasPublishedGates: true,
      }),
    ).toBe(false)
  })

  it('sin grabación GPS no graba vídeo', () => {
    expect(
      shouldGoProShutterBeActive({
        gpsRecording: false,
        gpsPaused: false,
        startGateCrossed: true,
        hasPublishedGates: false,
      }),
    ).toBe(false)
  })
})
