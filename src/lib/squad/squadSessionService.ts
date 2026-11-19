import { createClient } from '@/core/infrastructure/supabase/client'
import type {
  SquadLobby,
  SquadMemberPosition,
  SquadSessionResults,
  SquadSessionResultRow,
  SquadSessionRow,
  SquadSessionStatus,
} from './types'

function parseLobby(data: unknown): SquadLobby {
  const raw = data as {
    session: SquadSessionRow
    members: SquadLobby['members']
    is_host: boolean
  }
  return {
    session: raw.session,
    members: Array.isArray(raw.members)
      ? raw.members.filter((m: { left_at?: string | null }) => !m.left_at)
      : [],
    is_host: Boolean(raw.is_host),
  }
}

function parsePositions(data: unknown): SquadMemberPosition[] {
  if (!Array.isArray(data)) return []
  return data as SquadMemberPosition[]
}

export async function createSquadSession(
  routeId?: string | null,
  options?: { code?: string | null; t0EpochMs?: number | null }
): Promise<SquadSessionRow> {
  const supabase = createClient()
  const { data, error } = await supabase.rpc('create_squad_session', {
    p_route_id: routeId ?? null,
    p_code: options?.code ?? null,
    p_t0_epoch_ms: options?.t0EpochMs ?? null,
  })
  if (error) throw error
  return data as SquadSessionRow
}

export async function joinSquadSession(code: string): Promise<string> {
  const supabase = createClient()
  const { data, error } = await supabase.rpc('join_squad_session', {
    p_code: code.trim().toUpperCase(),
  })
  if (error) throw error
  return data as string
}

export async function fetchSquadLobby(sessionId: string): Promise<SquadLobby> {
  const supabase = createClient()
  const { data, error } = await supabase.rpc('get_squad_lobby', {
    p_session_id: sessionId,
  })
  if (error) throw error
  return parseLobby(data)
}

export async function setSquadSessionStatus(
  sessionId: string,
  status: SquadSessionStatus,
  t0EpochMs?: number | null
): Promise<SquadSessionRow> {
  const supabase = createClient()
  const { data, error } = await supabase.rpc('set_squad_session_status', {
    p_session_id: sessionId,
    p_status: status,
    p_t0_epoch_ms: t0EpochMs ?? null,
  })
  if (error) throw error
  return data as SquadSessionRow
}

export async function kickSquadMember(
  sessionId: string,
  userId: string
): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.rpc('kick_squad_member', {
    p_session_id: sessionId,
    p_user_id: userId,
  })
  if (error) throw error
}

export async function linkSquadMemberAttempt(
  sessionId: string,
  attemptId: string
): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.rpc('link_squad_member_attempt', {
    p_session_id: sessionId,
    p_attempt_id: attemptId,
  })
  if (error) throw error
}

export async function upsertSquadMemberPosition(params: {
  sessionId: string
  latitude: number
  longitude: number
  speedMps?: number | null
  accuracyM?: number | null
}): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.rpc('upsert_squad_member_position', {
    p_session_id: params.sessionId,
    p_latitude: params.latitude,
    p_longitude: params.longitude,
    p_speed_mps: params.speedMps ?? null,
    p_accuracy_m: params.accuracyM ?? null,
  })
  if (error) throw error
}

export async function listSquadMemberPositions(
  sessionId: string
): Promise<SquadMemberPosition[]> {
  const supabase = createClient()
  const { data, error } = await supabase.rpc('list_squad_member_positions', {
    p_session_id: sessionId,
  })
  if (error) throw error
  return parsePositions(data)
}

export async function fetchSquadSessionResults(
  sessionId: string
): Promise<SquadSessionResults> {
  const supabase = createClient()
  const { data, error } = await supabase.rpc('get_squad_session_results', {
    p_session_id: sessionId,
  })
  if (error) throw error
  const raw = data as {
    session: SquadSessionRow
    results: SquadSessionResultRow[] | null
  }
  return {
    session: raw.session,
    results: Array.isArray(raw.results) ? raw.results : [],
  }
}

export function squadJoinPayload(code: string): string {
  const norm = code.trim().toUpperCase()
  if (typeof window === 'undefined') return norm
  const url = new URL(window.location.href)
  url.searchParams.set('squad', norm)
  return url.toString()
}
