/**
 * Flujos de la bajada en el teléfono:
 * guardar mientras se rueda, recuperar al volver y confirmar al terminar.
 */

type StoredPoint = {
  sessionId: string
  latitude: number
  longitude: number
  altitude: number | null
  accuracy: number | null
  speed: number
  heading: null
  timestamp: string
  orderIndex: number
  synced: boolean
}

type StoredSession = { id: string; status: string }

const mockLiveDb = {
  sessions: new Map<string, StoredSession>(),
  points: [] as StoredPoint[],
  failBatch: false,
}

jest.mock('@/services/IndexedDBService', () => ({
  indexedDBService: {
    saveSession: jest.fn(async (session: StoredSession) => {
      mockLiveDb.sessions.set(session.id, session)
    }),
    getSession: jest.fn(async (id: string) => mockLiveDb.sessions.get(id) ?? null),
    getSessionPoints: jest.fn(async (sessionId: string) =>
      mockLiveDb.points
        .filter((point) => point.sessionId === sessionId)
        .sort((a, b) => a.orderIndex - b.orderIndex)
    ),
    getSessionPointsCount: jest.fn(async (sessionId: string) =>
      mockLiveDb.points.filter((point) => point.sessionId === sessionId).length
    ),
    getSessionEndpoints: jest.fn(async (sessionId: string) => {
      const rows = mockLiveDb.points
        .filter((point) => point.sessionId === sessionId)
        .sort((a, b) => a.orderIndex - b.orderIndex)
      if (rows.length < 2) return null
      return { first: rows[0]!, last: rows[rows.length - 1]!, count: rows.length }
    }),
    savePointsBatch: jest.fn(async (batch: StoredPoint[]) => {
      if (mockLiveDb.failBatch) throw new Error('disco lleno')
      mockLiveDb.points.push(...batch)
    }),
    deleteSession: jest.fn(async (id: string) => {
      mockLiveDb.sessions.delete(id)
      mockLiveDb.points = mockLiveDb.points.filter((point) => point.sessionId !== id)
    }),
  },
}))

import { liveRideJournal, peekLiveRide } from './liveRideJournal'

function point(index: number) {
  return {
    latitude: -13.5 + index * 0.001,
    longitude: -71.97,
    accuracy: 8,
    timestamp: new Date(1_700_000_000_000 + index * 1000),
  }
}

beforeEach(() => {
  localStorage.clear()
  mockLiveDb.sessions.clear()
  mockLiveDb.points = []
  mockLiveDb.failBatch = false
  liveRideJournal.discard()
})

afterEach(() => {
  liveRideJournal.discard()
})

describe('bajada en curso', () => {
  it('guarda los puntos en el teléfono mientras se rueda', async () => {
    liveRideJournal.begin({
      sessionId: 'ride-libre',
      userId: 'user-1',
      recordingTarget: 'new',
    })

    liveRideJournal.append(point(0))
    liveRideJournal.append(point(1))
    liveRideJournal.append(point(2))
    await liveRideJournal.flush()

    expect(peekLiveRide()).toBe(true)
    expect(mockLiveDb.sessions.get('ride-libre')?.status).toBe('in-progress')
    expect(mockLiveDb.points.map((row) => row.orderIndex)).toEqual([0, 1, 2])

    const stored = await liveRideJournal.readMapPoints()
    expect(stored).toHaveLength(3)
    expect(stored[0]?.latitude).toBeCloseTo(-13.5)
    expect(stored[2]?.latitude).toBeCloseTo(-13.498)
    expect(liveRideJournal.currentMeta()?.distanceM).toBeGreaterThan(100)
  })

  it('ignora un punto sin coordenada válida', async () => {
    liveRideJournal.begin({
      sessionId: 'ride-libre',
      userId: 'user-1',
      recordingTarget: 'new',
    })
    liveRideJournal.append(point(0))
    liveRideJournal.append({ latitude: Number.NaN, longitude: -71.97 })
    await liveRideJournal.flush()

    expect(await liveRideJournal.readMapPoints()).toHaveLength(1)
  })

  it('al confirmar, el trazado completo sale de la base y no del recorte del mapa', async () => {
    liveRideJournal.begin({
      sessionId: 'ride-larga',
      userId: 'user-1',
      recordingTarget: 'new',
    })
    for (let i = 0; i < 400; i++) liveRideJournal.append(point(i))
    await liveRideJournal.flush()

    const snap = await liveRideJournal.attachExisting()
    const full = await liveRideJournal.readMapPoints()

    expect(snap?.pointCount).toBe(400)
    expect(snap!.display.length).toBeLessThan(400)
    expect(snap!.display[snap!.display.length - 1]?.latitude).toBeCloseTo(full[399]!.latitude)
    expect(full).toHaveLength(400)
  })

  it('recupera la ruta publicada y descuenta la pausa al volver', async () => {
    const startedAtMs = Date.now() - 20_000
    liveRideJournal.begin({
      sessionId: 'ride-ruta',
      userId: 'user-1',
      recordingTarget: { routeId: 'ruta-1' },
    })
    liveRideJournal.append(point(0))
    liveRideJournal.append(point(1))
    liveRideJournal.note({
      startedAtMs,
      startGateCrossed: true,
      awaitingStartGate: false,
      pauses: [{ startedAtMs: startedAtMs + 5_000, endedAtMs: startedAtMs + 15_000 }],
    })
    await liveRideJournal.flush()

    const snap = await liveRideJournal.attachExisting()

    expect(snap?.recordingTarget).toEqual({ routeId: 'ruta-1' })
    expect(snap?.startGateCrossed).toBe(true)
    expect(snap?.awaitingStartGate).toBe(false)
    expect(snap?.pointCount).toBe(2)
    expect(snap!.elapsedSec).toBeGreaterThan(8)
    expect(snap!.elapsedSec).toBeLessThan(12)
  })

  it('no retoma una bajada que ya se sincronizó', async () => {
    liveRideJournal.begin({
      sessionId: 'ride-lista',
      userId: 'user-1',
      recordingTarget: 'new',
    })
    liveRideJournal.append(point(0))
    await liveRideJournal.flush()
    mockLiveDb.sessions.set('ride-lista', { id: 'ride-lista', status: 'synced' })

    expect(await liveRideJournal.attachExisting()).toBeNull()
    expect(peekLiveRide()).toBe(false)
  })

  it('si el disco falla, los puntos siguen disponibles para confirmar', async () => {
    liveRideJournal.begin({
      sessionId: 'ride-disco',
      userId: 'user-1',
      recordingTarget: 'new',
    })
    mockLiveDb.failBatch = true
    liveRideJournal.append(point(0))
    liveRideJournal.append(point(1))

    const stored = await liveRideJournal.readMapPoints()

    expect(stored).toHaveLength(2)
    expect(peekLiveRide()).toBe(true)
  })

  it('una bajada nueva no mezcla los puntos de la anterior', async () => {
    liveRideJournal.begin({
      sessionId: 'ride-a',
      userId: 'user-1',
      recordingTarget: 'new',
    })
    liveRideJournal.append(point(0))
    liveRideJournal.append(point(1))
    await liveRideJournal.flush()
    liveRideJournal.discard()

    liveRideJournal.begin({
      sessionId: 'ride-b',
      userId: 'user-1',
      recordingTarget: { routeId: 'ruta-2' },
    })
    liveRideJournal.append(point(3))
    await liveRideJournal.flush()

    const stored = await liveRideJournal.readMapPoints()
    expect(stored).toHaveLength(1)
    expect(stored[0]?.latitude).toBeCloseTo(point(3).latitude)
    expect(mockLiveDb.points.every((row) => row.sessionId === 'ride-b')).toBe(true)
  })

  it('confirmar sella la sesión sin borrar los puntos del teléfono', async () => {
    liveRideJournal.begin({
      sessionId: 'ride-seal',
      userId: 'user-1',
      recordingTarget: 'new',
    })
    liveRideJournal.append(point(0))
    liveRideJournal.append(point(1))
    liveRideJournal.append(point(2))
    await liveRideJournal.flush()

    const sealed = await liveRideJournal.sealAsFreeRide({
      userId: 'user-1',
      routeName: 'Yuncaypata libre',
      description: 'test',
      trackType: 'trail',
      pathLengthKm: 0.4,
    })

    expect(sealed).toEqual({ sessionId: 'ride-seal', pointCount: 3 })
    expect(peekLiveRide()).toBe(false)
    expect(mockLiveDb.points.filter((row) => row.sessionId === 'ride-seal')).toHaveLength(3)
    expect(mockLiveDb.sessions.get('ride-seal')?.status).toBe('completed')
  })

  it('cancelar borra el aviso para no volver a una bajada cerrada', async () => {
    liveRideJournal.begin({
      sessionId: 'ride-cancel',
      userId: 'user-1',
      recordingTarget: 'new',
    })
    liveRideJournal.append(point(0))
    await liveRideJournal.flush()
    liveRideJournal.discard()

    expect(peekLiveRide()).toBe(false)
    expect(await liveRideJournal.readMapPoints()).toEqual([])
    expect(mockLiveDb.points).toHaveLength(0)
  })
})
