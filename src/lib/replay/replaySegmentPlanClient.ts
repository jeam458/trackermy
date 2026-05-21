import type { RideSegmentPlan } from '@/lib/rideSegmentCoach'

let activeAttemptId: string | null = null
let activePlan: RideSegmentPlan | null = null

/** Plan de tramos calculado en replay/estadísticas; vive en memoria de la pestaña. */
export function setReplaySegmentPlan(attemptId: string, plan: RideSegmentPlan | null): void {
  activeAttemptId = attemptId
  activePlan = plan
}

export function getReplaySegmentPlan(attemptId: string | null | undefined): RideSegmentPlan | null {
  if (!attemptId || attemptId !== activeAttemptId) return null
  return activePlan
}

export function clearReplaySegmentPlan(): void {
  activeAttemptId = null
  activePlan = null
}
