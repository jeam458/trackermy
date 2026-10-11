import { parseSquadCodeFromScan } from '@/lib/squad/parseSquadCodeFromScan'
import {
  createOfflineSquadCard,
  encodeSquadQr,
  lobbyFromOfflineCard,
  memberCardFromQr,
  parseSquadQr,
  reconcileOfflineSquad,
} from '@/lib/squad/offlineSquad'

describe('QR de squad offline', () => {
  const card = createOfflineSquadCard({
    routeId: 'route-1',
    routeName: 'Bajada Norte',
    hostUserId: 'host-1',
    hostName: 'Jean',
    now: 1_700_000_000_000,
    code: 'ABC234',
    localId: 'local-1',
  })

  it('crea un código de 6 caracteres y la hora de salida', () => {
    const generated = createOfflineSquadCard({
      routeId: null,
      routeName: null,
      hostUserId: 'host-1',
      hostName: 'Jean',
      now: 10,
    })
    expect(generated.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/)
    expect(generated.t0EpochMs).toBe(10)
    expect(generated.role).toBe('host')
    expect(generated.serverSessionId).toBeNull()
  })

  it('el QR lleva código, ruta, host y hora de salida', () => {
    const raw = encodeSquadQr(card)
    const parsed = parseSquadQr(raw)
    expect(parsed).toEqual({
      v: 1,
      code: 'ABC234',
      routeId: 'route-1',
      routeName: 'Bajada Norte',
      hostUserId: 'host-1',
      hostName: 'Jean',
      t0: 1_700_000_000_000,
    })
    expect(parseSquadCodeFromScan(raw)).toBe('ABC234')
  })

  it('al escanear queda una copia local del miembro', () => {
    const member = memberCardFromQr(parseSquadQr(encodeSquadQr(card))!, {
      localId: 'member-local',
    })
    expect(member.role).toBe('member')
    expect(member.code).toBe('ABC234')
    expect(member.routeName).toBe('Bajada Norte')
    expect(member.hostName).toBe('Jean')
    expect(member.t0EpochMs).toBe(1_700_000_000_000)
    expect(member.serverSessionId).toBeNull()

    const lobby = lobbyFromOfflineCard(member, 'member-user')
    expect(lobby.session.code).toBe('ABC234')
    expect(lobby.is_host).toBe(false)
    expect(lobby.members.map((m) => m.full_name)).toEqual(['Jean', 'Tú'])
  })
})

describe('reconcileOfflineSquad', () => {
  const base = createOfflineSquadCard({
    routeId: 'route-1',
    routeName: 'Bajada Norte',
    hostUserId: 'host-1',
    hostName: 'Jean',
    now: 50,
    code: 'ABC234',
    localId: 'local-1',
  })

  it('el host publica la sesión con el mismo código y hora', async () => {
    const createServerSession = jest.fn(async () => ({ id: 'srv-1' }))
    const joinServerSession = jest.fn()
    const linkAttempt = jest.fn()
    const next = await reconcileOfflineSquad(
      { ...base, pendingAttemptId: 'att-1' },
      { createServerSession, joinServerSession, linkAttempt }
    )
    expect(createServerSession).toHaveBeenCalledWith({
      code: 'ABC234',
      routeId: 'route-1',
      t0EpochMs: 50,
    })
    expect(joinServerSession).not.toHaveBeenCalled()
    expect(linkAttempt).toHaveBeenCalledWith('srv-1', 'att-1')
    expect(next.serverSessionId).toBe('srv-1')
    expect(next.pendingAttemptId).toBeNull()
  })

  it('el miembro se une por código cuando el host ya publicó', async () => {
    const member = memberCardFromQr(parseSquadQr(encodeSquadQr(base))!, { localId: 'm1' })
    const joinServerSession = jest.fn(async () => 'srv-9')
    const next = await reconcileOfflineSquad(member, {
      createServerSession: jest.fn(),
      joinServerSession,
      linkAttempt: jest.fn(),
    })
    expect(joinServerSession).toHaveBeenCalledWith('ABC234')
    expect(next.serverSessionId).toBe('srv-9')
  })

  it('si el host aún no publicó, el miembro conserva la copia local', async () => {
    const member = memberCardFromQr(parseSquadQr(encodeSquadQr(base))!, { localId: 'm1' })
    const next = await reconcileOfflineSquad(member, {
      createServerSession: jest.fn(),
      joinServerSession: async () => {
        throw new Error('Sesión no encontrada o expirada')
      },
      linkAttempt: jest.fn(),
    })
    expect(next.serverSessionId).toBeNull()
    expect(next.code).toBe('ABC234')
  })
})
