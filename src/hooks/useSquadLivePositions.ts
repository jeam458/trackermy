'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/core/infrastructure/supabase/client'
import {
  listSquadMemberPositions,
  upsertSquadMemberPosition,
} from '@/lib/squad/squadSessionService'
import type { SquadMemberPosition, SquadPeerMapMarker } from '@/lib/squad/types'

type PositionInput = {
  latitude: number
  longitude: number
  speedMps?: number | null
  accuracyM?: number | null
} | null

export function useSquadLivePositions(options: {
  sessionId: string | null
  currentUserId: string | null
  position: PositionInput
  enabled: boolean
}) {
  const { sessionId, currentUserId, position, enabled } = options
  const [positions, setPositions] = useState<SquadMemberPosition[]>([])
  const lastPublishMs = useRef(0)
  const publishInFlight = useRef(false)

  const refreshPositions = useCallback(async () => {
    if (!sessionId) {
      setPositions([])
      return
    }
    try {
      const rows = await listSquadMemberPositions(sessionId)
      setPositions(rows)
    } catch {
      /* ignore transient errors during ride */
    }
  }, [sessionId])

  useEffect(() => {
    if (!sessionId) {
      setPositions([])
      return
    }
    void refreshPositions()
  }, [sessionId, refreshPositions])

  useEffect(() => {
    if (!sessionId || !enabled) return
    const supabase = createClient()
    const channel = supabase
      .channel(`squad-pos-${sessionId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'squad_member_positions',
          filter: `session_id=eq.${sessionId}`,
        },
        () => {
          void refreshPositions()
        }
      )
      .subscribe()

    const poll = window.setInterval(() => {
      void refreshPositions()
    }, 5000)

    return () => {
      window.clearInterval(poll)
      void supabase.removeChannel(channel)
    }
  }, [sessionId, enabled, refreshPositions])

  useEffect(() => {
    if (!enabled || !sessionId || !currentUserId || !position) return
    const now = Date.now()
    if (now - lastPublishMs.current < 3500) return
    if (publishInFlight.current) return

    publishInFlight.current = true
    lastPublishMs.current = now
    void upsertSquadMemberPosition({
      sessionId,
      latitude: position.latitude,
      longitude: position.longitude,
      speedMps: position.speedMps ?? null,
      accuracyM: position.accuracyM ?? null,
    })
      .catch(() => {
        lastPublishMs.current = 0
      })
      .finally(() => {
        publishInFlight.current = false
      })
  }, [enabled, sessionId, currentUserId, position])

  const peerMarkers = useMemo((): SquadPeerMapMarker[] => {
    if (!currentUserId) return []
    return positions
      .filter((p) => p.user_id !== currentUserId)
      .map((p) => ({
        userId: p.user_id,
        latitude: p.latitude,
        longitude: p.longitude,
        displayName: p.full_name,
        avatarUrl: p.avatar_url,
      }))
  }, [positions, currentUserId])

  return { positions, peerMarkers, refreshPositions }
}
