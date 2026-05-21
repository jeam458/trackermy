import type { PetReplayTickDetail } from '@/lib/guide-ai/guideUiTelemetry'
import type { GuideSessionReplaySignal } from '@/lib/guide-ai/types'
import type { RideSegmentPlan } from '@/lib/rideSegmentCoach'
import { segmentIndexAtElapsed } from '@/lib/rideSegmentCoach'

/** Instantánea única para coach + mapa (misma que muestra el reproductor). */
export type ReplayCoachSyncInput = {
  elapsedSec: number
  speedKmh: number | null
  altitudeM: number | null
  gradePctEst: number | null
  verticalMode: PetReplayTickDetail['vertical_mode']
  uphillPedalingLikely: boolean
  playing: boolean
}

export function replayCoachSyncFromTick(detail: PetReplayTickDetail): ReplayCoachSyncInput {
  return {
    elapsedSec: detail.elapsed_sec,
    speedKmh: detail.speed_kmh,
    altitudeM: detail.altitude_m,
    gradePctEst: detail.grade_pct_est ?? null,
    verticalMode: detail.vertical_mode ?? null,
    uphillPedalingLikely: Boolean(detail.uphill_pedaling_likely),
    playing: detail.playing,
  }
}

export function replaySignalFromSync(sync: ReplayCoachSyncInput): GuideSessionReplaySignal {
  return {
    kind: 'replay_signal',
    action: 'tick',
    elapsed_sec: sync.elapsedSec,
    speed_kmh: sync.speedKmh,
    altitude_m: sync.altitudeM,
    at: Date.now(),
    grade_pct_est: sync.gradePctEst,
    vertical_mode: sync.verticalMode,
    uphill_pedaling_likely: sync.uphillPedalingLikely,
  }
}

/** Índice de tramo alineado al reloj del replay (mismo eje que `interpolateReplayFrame`). */
export function replaySegmentIndexAtSync(plan: RideSegmentPlan, elapsedSec: number): number {
  return segmentIndexAtElapsed(plan, elapsedSec)
}

/**
 * Dispara narración de tramo al cruzar `startSec` (no esperar al centro del tramo).
 * `lastIndex` = -1 al inicio o tras seek antes del primer tramo.
 */
export function replaySegmentBoundaryCrossed(
  plan: RideSegmentPlan,
  elapsedSec: number,
  lastIndex: number
): { crossed: boolean; segmentIndex: number } {
  const idx = replaySegmentIndexAtSync(plan, elapsedSec)
  if (idx <= lastIndex) return { crossed: false, segmentIndex: idx }
  const seg = plan.segments.find((s) => s.index === idx)
  if (!seg) return { crossed: false, segmentIndex: idx }
  if (elapsedSec < seg.startSec - 0.05) return { crossed: false, segmentIndex: lastIndex }
  return { crossed: true, segmentIndex: idx }
}

export function roundReplayElapsed(sec: number): number {
  return Math.round(sec * 10) / 10
}

/** Última muestra de la cola de replay (fallback LLM). */
export function replayCoachSyncFromSignals(
  signals: GuideSessionReplaySignal[] | null | undefined
): ReplayCoachSyncInput | null {
  if (!signals?.length) return null
  for (let i = signals.length - 1; i >= 0; i--) {
    const s = signals[i]!
    if (typeof s.elapsed_sec !== 'number' || !Number.isFinite(s.elapsed_sec)) continue
    return {
      elapsedSec: s.elapsed_sec,
      speedKmh: s.speed_kmh ?? null,
      altitudeM: s.altitude_m ?? null,
      gradePctEst: s.grade_pct_est ?? null,
      verticalMode: s.vertical_mode ?? null,
      uphillPedalingLikely: Boolean(s.uphill_pedaling_likely),
      playing: s.action === 'tick' || s.action === 'play',
    }
  }
  return null
}
