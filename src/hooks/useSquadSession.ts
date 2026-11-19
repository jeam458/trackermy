'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/core/infrastructure/supabase/client'
import { isDeviceOffline } from '@/lib/authSession'
import {
  createOfflineSquadCard,
  encodeSquadQr,
  lobbyFromOfflineCard,
  memberCardFromCode,
  memberCardFromQr,
  parseSquadQr,
  type OfflineSquadCard,
  type PendingSquadRide,
} from '@/lib/squad/offlineSquad'
import { readOfflineSquadCard, writeOfflineSquadCard } from '@/lib/squad/offlineSquadStore'
import { parseSquadCodeFromScan } from '@/lib/squad/parseSquadCodeFromScan'
import { publishOfflineSquadCard } from '@/lib/squad/publishOfflineSquad'
import {
  createSquadSession,
  fetchSquadLobby,
  joinSquadSession,
  linkSquadMemberAttempt,
  setSquadSessionStatus,
} from '@/lib/squad/squadSessionService'
import type { SquadLobby, SquadSessionStatus } from '@/lib/squad/types'
import { SQUAD_SESSION_STORAGE_KEY } from '@/lib/squad/types'

function squadErrorMessage(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message.trim()) return e.message
  if (e && typeof e === 'object' && 'message' in e) {
    const m = (e as { message?: unknown }).message
    if (typeof m === 'string' && m.trim()) return m
  }
  return fallback
}

function isNetworkFailure(error: unknown): boolean {
  if (isDeviceOffline()) return true
  return /failed to fetch|network|offline|load failed|timeout|fetch/i.test(squadErrorMessage(error, ''))
}

function readStoredSessionId(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return localStorage.getItem(SQUAD_SESSION_STORAGE_KEY)
  } catch {
    return null
  }
}

function writeStoredSessionId(sessionId: string | null) {
  if (typeof window === 'undefined') return
  try {
    if (sessionId) localStorage.setItem(SQUAD_SESSION_STORAGE_KEY, sessionId)
    else localStorage.removeItem(SQUAD_SESSION_STORAGE_KEY)
  } catch {
    /* noop */
  }
}

export function useSquadSession(options?: {
  routeId?: string | null
  routeName?: string | null
  userId?: string | null
  hostName?: string | null
}) {
  const routeId = options?.routeId ?? null
  const routeName = options?.routeName ?? null
  const userId = options?.userId ?? null
  const hostName = options?.hostName ?? null

  const [sessionId, setSessionId] = useState<string | null>(null)
  const [lobby, setLobby] = useState<SquadLobby | null>(null)
  const [offlineCard, setOfflineCard] = useState<OfflineSquadCard | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const refreshInFlight = useRef(false)
  const syncInFlight = useRef(false)

  const refreshLobby = useCallback(async (sid?: string | null) => {
    const id = sid ?? sessionId
    if (!id) {
      setLobby(null)
      return null
    }
    if (refreshInFlight.current) return null
    refreshInFlight.current = true
    try {
      const next = await fetchSquadLobby(id)
      setLobby(next)
      setError(null)
      if (next.session.status === 'finished' || next.session.status === 'expired') {
        writeStoredSessionId(null)
        writeOfflineSquadCard(null)
        setSessionId(null)
        setLobby(null)
        setOfflineCard(null)
        return null
      }
      return next
    } catch (e) {
      const msg = squadErrorMessage(e, 'No se pudo cargar el squad')
      if (!readOfflineSquadCard()) setError(msg)
      if (/no perteneces|no encontrada|expirada/i.test(msg) && !isNetworkFailure(e)) {
        writeStoredSessionId(null)
        setSessionId(null)
        setLobby(null)
      }
      return null
    } finally {
      refreshInFlight.current = false
    }
  }, [sessionId])

  const applyCard = useCallback((card: OfflineSquadCard | null) => {
    const stored = writeOfflineSquadCard(card)
    setOfflineCard(card)
    if (card && !stored) {
      setError('No se pudo guardar el squad en este teléfono. Revisa el espacio del dispositivo.')
    }
    if (card?.serverSessionId) {
      writeStoredSessionId(card.serverSessionId)
      setSessionId(card.serverSessionId)
    }
  }, [])

  const syncCard = useCallback(async (card: OfflineSquadCard) => {
    if (isDeviceOffline() || syncInFlight.current) return card
    syncInFlight.current = true
    try {
      const next = await publishOfflineSquadCard(card, userId)
      applyCard(next)
      if (next.serverSessionId) void refreshLobby(next.serverSessionId)
      return next
    } catch (e) {
      if (!isNetworkFailure(e)) {
        setError(squadErrorMessage(e, 'No se pudo publicar el squad'))
      }
      return card
    } finally {
      syncInFlight.current = false
    }
  }, [applyCard, refreshLobby, userId])

  useEffect(() => {
    const card = readOfflineSquadCard()
    if (card) setOfflineCard(card)
    const stored = card?.serverSessionId ?? readStoredSessionId()
    if (stored) {
      setSessionId(stored)
      void refreshLobby(stored)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!offlineCard) return
    const needsSync =
      !offlineCard.serverSessionId ||
      Boolean(offlineCard.pendingAttemptId) ||
      Boolean(offlineCard.pendingRide) ||
      offlineCard.clipsSynced === false
    if (!needsSync) return
    const run = () => {
      const latest = readOfflineSquadCard()
      if (latest) void syncCard(latest)
    }
    window.addEventListener('online', run)
    run()
    const poll = window.setInterval(run, 20_000)
    return () => {
      window.removeEventListener('online', run)
      window.clearInterval(poll)
    }
  }, [offlineCard, syncCard])

  useEffect(() => {
    if (!sessionId || !userId) return
    const supabase = createClient()
    const channel = supabase
      .channel(`squad-lobby-${sessionId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'squad_sessions', filter: `id=eq.${sessionId}` },
        () => {
          void refreshLobby(sessionId)
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'squad_session_members',
          filter: `session_id=eq.${sessionId}`,
        },
        () => {
          void refreshLobby(sessionId)
        }
      )
      .subscribe()

    const poll = window.setInterval(() => {
      void refreshLobby(sessionId)
    }, 12_000)

    return () => {
      window.clearInterval(poll)
      void supabase.removeChannel(channel)
    }
  }, [sessionId, userId, refreshLobby])

  const bindSession = useCallback((sid: string) => {
    writeStoredSessionId(sid)
    setSessionId(sid)
    void refreshLobby(sid)
  }, [refreshLobby])

  const createSession = useCallback(async () => {
    setLoading(true)
    setError(null)
    const makeLocal = () => {
      if (!userId) throw new Error('Inicia sesión para crear el squad')
      const card = createOfflineSquadCard({
        routeId,
        routeName,
        hostUserId: userId,
        hostName: hostName ?? 'Anfitrión',
      })
      applyCard(card)
      setLobby(lobbyFromOfflineCard(card, userId))
      return card
    }
    const local = makeLocal()
    try {
      if (isDeviceOffline()) return null
      const row = await Promise.race([
        createSquadSession(routeId, { code: local.code, t0EpochMs: local.t0EpochMs }),
        new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('timeout')), 12_000)
        }),
      ])
      const card = { ...local, serverSessionId: row.id, code: row.code }
      applyCard(card)
      bindSession(row.id)
      return row
    } catch (e) {
      if (!isNetworkFailure(e)) {
        setError(squadErrorMessage(e, 'El squad quedó en el teléfono. Se publica cuando haya señal.'))
      }
      return null
    } finally {
      setLoading(false)
    }
  }, [applyCard, bindSession, hostName, routeId, routeName, userId])

  const joinSession = useCallback(async (code: string) => {
    setLoading(true)
    setError(null)
    const card = memberCardFromCode(code)
    applyCard(card)
    setLobby(lobbyFromOfflineCard(card, userId))
    try {
      if (isDeviceOffline()) return card.localId
      const sid = await Promise.race([
        joinSquadSession(code),
        new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('timeout')), 12_000)
        }),
      ])
      bindSession(sid)
      return sid
    } catch (e) {
      if (!isNetworkFailure(e)) {
        setError(squadErrorMessage(e, 'Quedaste en el squad de este teléfono. Se une al servidor cuando haya señal.'))
      }
      return card.localId
    } finally {
      setLoading(false)
    }
  }, [applyCard, bindSession, userId])

  const adoptScan = useCallback(async (raw: string) => {
    const payload = parseSquadQr(raw)
    if (payload) {
      setLoading(true)
      setError(null)
      try {
        const card = memberCardFromQr(payload)
        applyCard(card)
        setLobby(lobbyFromOfflineCard(card, userId))
        if (!isDeviceOffline()) {
          try {
            await syncCard(card)
          } catch {
            /* el squad ya está en este teléfono */
          }
        }
        return card.code
      } finally {
        setLoading(false)
      }
    }
    const code = parseSquadCodeFromScan(raw)
    if (!code) throw new Error('El QR no tiene un squad válido')
    return joinSession(code)
  }, [applyCard, joinSession, syncCard, userId])

  const leaveSession = useCallback(() => {
    writeStoredSessionId(null)
    applyCard(null)
    setSessionId(null)
    setLobby(null)
    setError(null)
  }, [applyCard])

  const updateStatus = useCallback(
    async (status: SquadSessionStatus, t0EpochMs?: number | null) => {
      const card = readOfflineSquadCard()
      if (card && !card.serverSessionId) {
        const next = { ...card, localStatus: status }
        applyCard(next)
        setLobby(lobbyFromOfflineCard(next, userId))
        return null
      }
      const sid = card?.serverSessionId ?? sessionId
      if (!sid) return null
      setLoading(true)
      setError(null)
      try {
        const row = await setSquadSessionStatus(sid, status, t0EpochMs)
        await refreshLobby(sid)
        return row
      } catch (e) {
        if (card && isNetworkFailure(e)) {
          const next = { ...card, localStatus: status }
          applyCard(next)
          return null
        }
        const msg = squadErrorMessage(e, 'No se pudo actualizar el estado')
        setError(msg)
        throw e
      } finally {
        setLoading(false)
      }
    },
    [applyCard, refreshLobby, sessionId, userId]
  )

  const kickMember = useCallback(async (userId: string) => {
    const card = readOfflineSquadCard()
    const sid = card?.serverSessionId ?? sessionId
    if (!sid) return
    setLoading(true)
    setError(null)
    try {
      if (isDeviceOffline()) {
        // Offline: can't kick from server, just remove from local lobby view
        if (lobby) {
          setLobby({
            ...lobby,
            members: lobby.members.filter((m) => m.user_id !== userId),
          })
        }
        return
      }
      const { kickSquadMember } = await import('@/lib/squad/squadSessionService')
      await kickSquadMember(sid, userId)
      await refreshLobby(sid)
    } catch (e) {
      if (!isNetworkFailure(e)) {
        setError(squadErrorMessage(e, 'No se pudo expulsar al miembro.'))
      }
    } finally {
      setLoading(false)
    }
  }, [applyCard, lobby, refreshLobby, sessionId])

  const pauseSession = useCallback(async () => {
    const card = readOfflineSquadCard()
    const sid = card?.serverSessionId ?? sessionId
    if (!sid) return
    try {
      await updateStatus('paused')
    } catch (e) {
      if (!isNetworkFailure(e)) {
        setError(squadErrorMessage(e, 'No se pudo pausar el squad.'))
      }
    }
  }, [sessionId, updateStatus])

  const resumeSession = useCallback(async () => {
    const card = readOfflineSquadCard()
    const sid = card?.serverSessionId ?? sessionId
    if (!sid) return
    try {
      await updateStatus('recording')
    } catch (e) {
      if (!isNetworkFailure(e)) {
        setError(squadErrorMessage(e, 'No se pudo reanudar el squad.'))
      }
    }
  }, [sessionId, updateStatus])

  const attachAttempt = useCallback(async (attemptId: string) => {
    const card = readOfflineSquadCard()
    if (card) {
      const next = { ...card, pendingAttemptId: attemptId }
      applyCard(next)
      if (!isDeviceOffline()) await syncCard(next)
      return
    }
    if (!sessionId) return
    try {
      await linkSquadMemberAttempt(sessionId, attemptId)
    } catch {
      /* no bloquea el guardado del intento */
    }
  }, [applyCard, sessionId, syncCard])

  const rememberUnsyncedRide = useCallback((ride: PendingSquadRide) => {
    const card = readOfflineSquadCard()
    if (!card) return
    const next = {
      ...card,
      pendingRide: ride,
      rideSessionId: ride.rideSessionId ?? card.rideSessionId,
      videoGpsOffsetMs: ride.videoGpsOffsetMs || card.videoGpsOffsetMs,
    }
    applyCard(next)
    if (!isDeviceOffline()) void syncCard(next)
  }, [applyCard, syncCard])

  const noteRideMedia = useCallback((rideSessionId: string, videoGpsOffsetMs: number) => {
    const card = readOfflineSquadCard()
    if (!card) return
    applyCard({ ...card, rideSessionId, videoGpsOffsetMs, clipsSynced: false })
  }, [applyCard])

  const lobbyForUi = lobby ?? (offlineCard ? lobbyFromOfflineCard(offlineCard, userId) : null)
  const qrValue = offlineCard
    ? encodeSquadQr(offlineCard)
    : lobbyForUi
      ? encodeSquadQr({
          code: lobbyForUi.session.code,
          routeId: lobbyForUi.session.route_id,
          routeName,
          hostUserId: lobbyForUi.session.host_user_id,
          hostName: lobbyForUi.members.find((member) => member.role === 'host')?.full_name ?? 'Anfitrión',
          t0EpochMs: lobbyForUi.session.t0_epoch_ms ?? Date.now(),
        })
      : ''

  return {
    sessionId,
    lobby: lobbyForUi,
    loading,
    error,
    isInSquad: Boolean(lobbyForUi),
    isHost: Boolean(lobbyForUi?.is_host),
    sessionCode: lobbyForUi?.session.code ?? null,
    sessionStatus: lobbyForUi?.session.status ?? null,
    qrValue,
    pendingSync: Boolean(offlineCard && !offlineCard.serverSessionId),
    offlineRouteName: offlineCard?.routeName ?? routeName,
    offlineHostName: offlineCard?.hostName ?? null,
    offlineDepartMs: offlineCard?.t0EpochMs ?? lobbyForUi?.session.t0_epoch_ms ?? null,
    createSession,
    joinSession,
    adoptScan,
    leaveSession,
    refreshLobby,
    updateStatus,
    pauseSession,
    resumeSession,
    attachAttempt,
    rememberUnsyncedRide,
    noteRideMedia,
    kickMember,
  }
}
