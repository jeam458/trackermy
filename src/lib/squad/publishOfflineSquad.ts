import { haversineMeters } from '@/services/recordingLocationPreflight'
import { savePublishedRouteAttempt } from '@/lib/savePublishedRouteAttempt'
import { savePrivateFreeRide } from '@/lib/saveRecordedFreeRide'
import type { OfflineSquadCard, PendingSquadRide } from '@/lib/squad/offlineSquad'
import { reconcileOfflineSquad } from '@/lib/squad/offlineSquad'
import {
  createSquadSession,
  joinSquadSession,
  linkSquadMemberAttempt,
} from '@/lib/squad/squadSessionService'
import { listLocalRideClips, markLocalRideClipUploaded } from '@/services/gopro/localRideVideoStore'
import { uploadGoProClipToAttempt } from '@/services/gopro/uploadGoProClipToAttempt'
import type { GPSPoint } from '@/services/RoutePerformanceService'
import type { MapPoint } from '@/hooks/useGPSRecorder'

function rideToMapPoints(ride: PendingSquadRide): MapPoint[] {
  return ride.points.map((point) => ({
    latitude: point.latitude,
    longitude: point.longitude,
    altitude: point.altitude,
    accuracy: point.accuracy,
    speed: point.speed,
    timestamp: point.timestamp ? new Date(point.timestamp) : undefined,
  }))
}

function toGpsPoints(points: MapPoint[]): GPSPoint[] {
  let lastMs = Date.now()
  const timestamps = points.map((point, index) => {
    const stamp = point.timestamp ?? new Date(lastMs + (index === 0 ? 0 : 1000))
    lastMs = stamp.getTime()
    return stamp
  })
  return points.map((point, index) => {
    const timestamp = timestamps[index]!
    let speed: number | null = null
    if (index > 0) {
      const prev = points[index - 1]!
      const prevTs = timestamps[index - 1]!
      const dt = (timestamp.getTime() - prevTs.getTime()) / 1000
      if (dt > 0) {
        speed = haversineMeters(prev.latitude, prev.longitude, point.latitude, point.longitude) / dt
      }
    }
    return {
      latitude: point.latitude,
      longitude: point.longitude,
      altitude: point.altitude ?? null,
      speed,
      timestamp,
      accuracy: point.accuracy,
    }
  })
}

async function uploadRideClips(card: OfflineSquadCard, attemptId: string, userId: string) {
  if (!card.rideSessionId) return
  const clips = (await listLocalRideClips()).filter(
    (clip) => clip.rideSessionId === card.rideSessionId && !clip.uploadedAt
  )
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i]!
    await uploadGoProClipToAttempt({
      userId,
      attemptId,
      clip,
      videoGpsOffsetMs: card.videoGpsOffsetMs,
      sortOrder: i,
      setAsPrimary: i === 0,
    })
    await markLocalRideClipUploaded(clip.id)
  }
}

/** Publica en el servidor la sesión guardada en el teléfono y enlaza intento y videos. */
export async function publishOfflineSquadCard(
  card: OfflineSquadCard,
  userId: string | null
): Promise<OfflineSquadCard> {
  const attemptBefore = card.pendingAttemptId
  let next = await reconcileOfflineSquad(card, {
    createServerSession: async (input) => {
      const row = await createSquadSession(input.routeId, {
        code: input.code,
        t0EpochMs: input.t0EpochMs,
      })
      return { id: row.id }
    },
    joinServerSession: (code) => joinSquadSession(code),
    linkAttempt: (sessionId, attemptId) => linkSquadMemberAttempt(sessionId, attemptId),
  })

  let attemptId = attemptBefore
  if (next.pendingRide && userId) {
    const ride = next.pendingRide
    const saved = await savePublishedRouteAttempt({
      routeId: ride.routeId,
      userId,
      exportedPoints: rideToMapPoints(ride),
      toGpsPoints,
      routesInMemory: [],
      offRouteFlag: ride.offRouteFlag,
      startGateCrossed: ride.startGateCrossed,
      gateTiming: ride.gateTiming,
      pauseIntervals: ride.pauseIntervals,
      offRouteAborted: ride.offRouteAborted,
      fallAborted: ride.fallAborted,
    })
    if (saved.kind === 'valid_attempt_saved') {
      attemptId = saved.attemptId
      next = {
        ...next,
        pendingRide: null,
        pendingAttemptId: saved.attemptId,
        rideSessionId: ride.rideSessionId ?? next.rideSessionId,
        videoGpsOffsetMs: ride.videoGpsOffsetMs || next.videoGpsOffsetMs,
      }
      if (next.serverSessionId) {
        await linkSquadMemberAttempt(next.serverSessionId, saved.attemptId)
        next = { ...next, pendingAttemptId: null }
      }
    } else if (saved.kind === 'queued_locally') {
      next = { ...next, pendingRide: null }
    } else {
      const points = rideToMapPoints(ride)
      let pathM = 0
      for (let i = 1; i < points.length; i++) {
        pathM += haversineMeters(
          points[i - 1]!.latitude,
          points[i - 1]!.longitude,
          points[i]!.latitude,
          points[i]!.longitude
        )
      }
      const free = await savePrivateFreeRide({
        userId,
        exportedPoints: points,
        toGpsPoints,
        pathLengthKm: pathM / 1000,
        routeName: undefined,
        trackType: 'trail',
        useOsmRoadSnap: false,
        useOsmTrailSnap: false,
        gateTiming: ride.gateTiming,
        pauseIntervals: ride.pauseIntervals,
      })
      next = {
        ...next,
        pendingRide: null,
        pendingAttemptId: free.attemptId ?? next.pendingAttemptId,
      }
    }
  }

  if (attemptId && userId && next.rideSessionId) {
    try {
      await uploadRideClips(next, attemptId, userId)
      next = { ...next, clipsSynced: true }
    } catch (error) {
      console.warn('GoPro: la subida del squad quedó pendiente', error)
      next = { ...next, clipsSynced: false }
    }
  }

  return next
}
