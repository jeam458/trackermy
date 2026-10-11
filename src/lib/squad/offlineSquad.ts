import type { SquadLobby, SquadLobbyMember, SquadSessionStatus } from '@/lib/squad/types'
import type { RouteAttemptGateTiming } from '@/lib/routeAttemptGateTiming'
import type { RecordingPauseInterval } from '@/lib/recordingPauseIntervals'

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const SQUAD_QR_PREFIX = 'patt-squad:'

export type SquadQrPayload = {
  v: 1
  code: string
  routeId: string | null
  routeName: string | null
  hostUserId: string
  hostName: string
  t0: number
}

export type OfflineSquadCard = {
  localId: string
  code: string
  routeId: string | null
  routeName: string | null
  hostUserId: string
  hostName: string
  t0EpochMs: number
  role: 'host' | 'member'
  serverSessionId: string | null
  pendingAttemptId: string | null
  rideSessionId: string | null
  videoGpsOffsetMs: number
  localStatus: SquadSessionStatus
  createdAt: string
  pendingRide: PendingSquadRide | null
  /** False mientras haya clips de GoPro por subir a la sesión. */
  clipsSynced: boolean
}

export type PendingSquadRide = {
  routeId: string
  userId: string
  points: Array<{
    latitude: number
    longitude: number
    altitude?: number
    accuracy?: number
    timestamp?: string
    speed?: number
  }>
  offRouteFlag: boolean
  startGateCrossed: boolean
  gateTiming: RouteAttemptGateTiming | null
  pauseIntervals: RecordingPauseInterval[]
  offRouteAborted: boolean
  fallAborted: boolean
  rideSessionId: string | null
  videoGpsOffsetMs: number
}

export function generateSquadCode(random: () => number = Math.random): string {
  let out = ''
  for (let i = 0; i < 6; i++) {
    out += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)]!
  }
  return out
}

export function createOfflineSquadCard(input: {
  routeId: string | null
  routeName: string | null
  hostUserId: string
  hostName: string
  now?: number
  code?: string
  localId?: string
}): OfflineSquadCard {
  const now = input.now ?? Date.now()
  return {
    localId: input.localId ?? newLocalId(),
    code: input.code ?? generateSquadCode(),
    routeId: input.routeId,
    routeName: input.routeName,
    hostUserId: input.hostUserId,
    hostName: input.hostName.trim() || 'Anfitrión',
    t0EpochMs: now,
    role: 'host',
    serverSessionId: null,
    pendingAttemptId: null,
    rideSessionId: null,
    videoGpsOffsetMs: 0,
    localStatus: 'lobby',
    createdAt: new Date(now).toISOString(),
    pendingRide: null,
    clipsSynced: true,
  }
}

export function encodeSquadQr(card: Pick<
  OfflineSquadCard,
  'code' | 'routeId' | 'routeName' | 'hostUserId' | 'hostName' | 't0EpochMs'
>): string {
  const payload: SquadQrPayload = {
    v: 1,
    code: card.code,
    routeId: card.routeId,
    routeName: card.routeName,
    hostUserId: card.hostUserId,
    hostName: card.hostName,
    t0: card.t0EpochMs,
  }
  return `${SQUAD_QR_PREFIX}${JSON.stringify(payload)}`
}

export function parseSquadQr(raw: string): SquadQrPayload | null {
  const text = raw.trim()
  const json = text.startsWith(SQUAD_QR_PREFIX) ? text.slice(SQUAD_QR_PREFIX.length) : text
  if (!json.startsWith('{')) return null
  try {
    const parsed = JSON.parse(json) as Partial<SquadQrPayload>
    if (parsed.v !== 1) return null
    const code = String(parsed.code ?? '')
      .trim()
      .toUpperCase()
    if (!/^[A-Z2-9]{6}$/.test(code)) return null
    const t0 = Number(parsed.t0)
    if (!Number.isFinite(t0)) return null
    return {
      v: 1,
      code,
      routeId: parsed.routeId ? String(parsed.routeId) : null,
      routeName: parsed.routeName ? String(parsed.routeName) : null,
      hostUserId: String(parsed.hostUserId ?? ''),
      hostName: String(parsed.hostName ?? 'Anfitrión'),
      t0,
    }
  } catch {
    return null
  }
}

export function memberCardFromQr(
  payload: SquadQrPayload,
  options?: { localId?: string; now?: number }
): OfflineSquadCard {
  const now = options?.now ?? Date.now()
  return {
    localId: options?.localId ?? newLocalId(),
    code: payload.code,
    routeId: payload.routeId,
    routeName: payload.routeName,
    hostUserId: payload.hostUserId,
    hostName: payload.hostName,
    t0EpochMs: payload.t0,
    role: 'member',
    serverSessionId: null,
    pendingAttemptId: null,
    rideSessionId: null,
    videoGpsOffsetMs: 0,
    localStatus: 'lobby',
    createdAt: new Date(now).toISOString(),
    pendingRide: null,
    clipsSynced: true,
  }
}

export function memberCardFromCode(code: string, now = Date.now()): OfflineSquadCard {
  return memberCardFromQr(
    {
      v: 1,
      code,
      routeId: null,
      routeName: null,
      hostUserId: '',
      hostName: 'Anfitrión',
      t0: now,
    },
    { now }
  )
}

export function lobbyFromOfflineCard(card: OfflineSquadCard, viewerUserId: string | null): SquadLobby {
  const hostMember = {
    session_id: card.serverSessionId ?? card.localId,
    user_id: card.hostUserId || 'host',
    role: 'host' as const,
    joined_at: card.createdAt,
    left_at: null,
    attempt_id: card.role === 'host' ? card.pendingAttemptId : null,
    full_name: card.hostName,
    avatar_url: null,
  }
  const members: SquadLobbyMember[] = [hostMember]
  if (card.role === 'member' && viewerUserId && viewerUserId !== card.hostUserId) {
    members.push({
      session_id: card.serverSessionId ?? card.localId,
      user_id: viewerUserId,
      role: 'member',
      joined_at: card.createdAt,
      left_at: null,
      attempt_id: card.pendingAttemptId,
      full_name: 'Tú',
      avatar_url: null,
    })
  }
  return {
    session: {
      id: card.serverSessionId ?? card.localId,
      code: card.code,
      host_user_id: card.hostUserId,
      route_id: card.routeId,
      status: card.localStatus,
      t0_epoch_ms: card.t0EpochMs,
      armed_at: null,
      recording_started_at: null,
      finished_at: null,
      expires_at: card.createdAt,
      created_at: card.createdAt,
    },
    members,
    is_host: card.role === 'host',
  }
}

function isWaitingForHost(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return /no encontrada|expirada|no encontr/i.test(message)
}

export async function reconcileOfflineSquad(
  card: OfflineSquadCard,
  deps: {
    createServerSession: (input: {
      code: string
      routeId: string | null
      t0EpochMs: number
    }) => Promise<{ id: string }>
    joinServerSession: (code: string) => Promise<string>
    linkAttempt: (sessionId: string, attemptId: string) => Promise<void>
    setStatus?: (sessionId: string, status: SquadSessionStatus, t0EpochMs: number) => Promise<void>
  }
): Promise<OfflineSquadCard> {
  let next = card
  if (!next.serverSessionId) {
    try {
      if (next.role === 'host') {
        const row = await deps.createServerSession({
          code: next.code,
          routeId: next.routeId,
          t0EpochMs: next.t0EpochMs,
        })
        next = { ...next, serverSessionId: row.id }
      } else {
        const id = await deps.joinServerSession(next.code)
        next = { ...next, serverSessionId: id }
      }
    } catch (error) {
      if (next.role === 'member' && isWaitingForHost(error)) return next
      throw error
    }
  }

  if (
    next.serverSessionId &&
    next.role === 'host' &&
    next.localStatus !== 'lobby' &&
    deps.setStatus
  ) {
    await deps.setStatus(next.serverSessionId, next.localStatus, next.t0EpochMs)
  }

  if (next.serverSessionId && next.pendingAttemptId) {
    await deps.linkAttempt(next.serverSessionId, next.pendingAttemptId)
    next = { ...next, pendingAttemptId: null }
  }

  return next
}

function newLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}
