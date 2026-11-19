export type SquadSessionStatus = 'lobby' | 'armed' | 'recording' | 'paused' | 'finished' | 'expired'

export type SquadSessionRow = {
  id: string
  code: string
  host_user_id: string
  route_id: string | null
  status: SquadSessionStatus
  t0_epoch_ms: number | null
  armed_at: string | null
  recording_started_at: string | null
  finished_at: string | null
  expires_at: string
  created_at: string
}

export type SquadLobbyMember = {
  session_id: string
  user_id: string
  role: 'host' | 'member'
  joined_at: string
  left_at: string | null
  attempt_id: string | null
  full_name: string | null
  avatar_url: string | null
}

export type SquadLobby = {
  session: SquadSessionRow
  members: SquadLobbyMember[]
  is_host: boolean
}

export type SquadMemberPosition = {
  user_id: string
  latitude: number
  longitude: number
  speed_mps: number | null
  accuracy_m: number | null
  updated_at: string
  full_name: string | null
  avatar_url: string | null
}

export type SquadPeerMapMarker = {
  userId: string
  latitude: number
  longitude: number
  displayName?: string | null
  avatarUrl?: string | null
}

export const SQUAD_SESSION_STORAGE_KEY = 'patt:squad-session-v1'

export type SquadSessionResultRow = {
  user_id: string
  role: 'host' | 'member'
  attempt_id: string | null
  full_name: string | null
  avatar_url: string | null
  total_time: number | null
  distance: number | null
  max_speed: number | null
  paused_time_seconds: number | null
  route_id: string | null
}

export type SquadSessionResults = {
  session: SquadSessionRow
  results: SquadSessionResultRow[]
}
