import type { GuideContext } from '@/lib/guide-ai/types'
import {
  buildReplayMicroZoneLine,
  buildReplaySegmentHook,
  formatCoachBubble,
  replayMicroZoneTitle,
  sanitizeCoachCopy,
  type ReplayMicroZone,
} from '@/lib/guide-ai/coachHumanizationSkill'
import type { ReplayCoachSyncInput } from '@/lib/guide-ai/replayCoachSync'
import { replaySignalFromSync, roundReplayElapsed } from '@/lib/guide-ai/replayCoachSync'
import {
  replayCoachTitleForSegment,
  segmentEntryAtElapsed,
  type RideSegmentCoachEntry,
  type RideSegmentPlan,
} from '@/lib/rideSegmentCoach'
import type { RiderGuideMood } from '@/lib/riderGuide'

export type { ReplayMicroZone } from '@/lib/guide-ai/coachHumanizationSkill'

export type ReplayLiveCoachMessage = {
  mood: RiderGuideMood
  title: string
  subtitle: string
  duration: number
  /** Para depuración / anti-desfase en UI */
  syncElapsedSec: number
}

export function inferReplayMicroZone(
  sync: ReplayCoachSyncInput,
  seg: RideSegmentCoachEntry | null
): ReplayMicroZone {
  if (sync.uphillPedalingLikely) return 'subida'
  const grade = sync.gradePctEst
  const vm = sync.verticalMode
  const v =
    typeof sync.speedKmh === 'number' && Number.isFinite(sync.speedKmh) ? sync.speedKmh : null

  if (vm === 'subida' || (grade != null && grade > 2)) return 'subida'
  if (vm === 'bajada' || (grade != null && grade < -6)) {
    if (v != null && v >= 38) return 'bajada_empinada'
    return 'bajada_suave'
  }
  if (vm === 'plano' || (grade != null && Math.abs(grade) <= 2)) {
    if (v != null && v >= 24 && seg && seg.distanceM >= 80) return 'plano_largo'
    if (v != null && v < 14) return 'ritmo_bajo'
    return 'neutral'
  }
  if (seg && seg.slopePct <= -3 && seg.slopePct >= -11 && v != null && v >= 14 && v <= seg.targetMaxKmh + 2) {
    return 'curva_tecnica'
  }
  if (seg && (seg.status === 'riesgo' || seg.status === 'rapido')) return 'ritmo_alto'
  if (seg && (seg.status === 'lento' || seg.status === 'paradas')) return 'ritmo_bajo'
  if (v != null && v >= 42) return 'ritmo_alto'
  if (v != null && v < 12) return 'ritmo_bajo'
  return 'neutral'
}

function fmtClock(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

function metricsLine(sync: ReplayCoachSyncInput): string {
  const e = roundReplayElapsed(sync.elapsedSec)
  const parts: string[] = [`Ahora T+${fmtClock(e)}`]
  const v = sync.speedKmh
  if (v != null && Number.isFinite(v)) parts.push(`${v.toFixed(1)} km/h`)
  if (sync.gradePctEst != null && Number.isFinite(sync.gradePctEst)) {
    parts.push(`${sync.gradePctEst > 0 ? '+' : ''}${Math.round(sync.gradePctEst)}%`)
  }
  return parts.join(' · ')
}

/** Coach instantáneo anclado al instante del reproductor (`sync`), no a una cola vieja. */
export function buildReplayLiveCoachMessage(
  ctx: GuideContext,
  sync: ReplayCoachSyncInput,
  plan: RideSegmentPlan | null,
  opts?: { forceSegmentIntro?: boolean; microZone?: ReplayMicroZone | null }
): ReplayLiveCoachMessage | null {
  void ctx
  if (!Number.isFinite(sync.elapsedSec) || sync.elapsedSec < 0) return null

  const seg = plan ? segmentEntryAtElapsed(plan, sync.elapsedSec) : null
  const tick = replaySignalFromSync(sync)
  const v = sync.speedKmh
  const zone = opts?.microZone ?? inferReplayMicroZone(sync, seg)
  const metrics = metricsLine(sync)

  if (opts?.forceSegmentIntro && seg) {
    const body = sanitizeCoachCopy(seg.narration_es || `${seg.diagnosis_es} ${seg.recommendation_es}`)
    const { title, subtitle } = formatCoachBubble({
      title: replayCoachTitleForSegment(seg),
      subtitle: [body, metrics].filter(Boolean).join(' '),
    })
    return {
      mood: 'guide',
      title,
      subtitle,
      duration: 4800,
      syncElapsedSec: sync.elapsedSec,
    }
  }

  if (seg && !opts?.microZone) {
    const body = sanitizeCoachCopy(
      buildReplaySegmentHook(seg) + (seg.recommendation_es || buildReplayMicroZoneLine(zone, v, seg))
    )
    const { title, subtitle } = formatCoachBubble({
      title: replayCoachTitleForSegment(seg),
      subtitle: [body, metrics].filter(Boolean).join(' '),
    })
    return {
      mood: seg.status === 'riesgo' ? 'warning' : 'guide',
      title,
      subtitle,
      duration: 4600,
      syncElapsedSec: sync.elapsedSec,
    }
  }

  void tick
  const { title, subtitle } = formatCoachBubble({
    title: replayMicroZoneTitle(zone),
    subtitle: [buildReplayMicroZoneLine(zone, v, seg), metrics].join(' '),
  })
  return {
    mood: zone === 'ritmo_alto' || zone === 'bajada_empinada' ? 'focus' : 'guide',
    title,
    subtitle,
    duration: 4000,
    syncElapsedSec: sync.elapsedSec,
  }
}
