/**
 * Intervalos de pausa manual (estilo ciclocomputador).
 * Durante pausa: no se registran fixes GPS ni avanza el cronómetro UI.
 */

export type RecordingPauseInterval = {
  startedAtMs: number
  endedAtMs?: number
}

export function startPauseInterval(
  intervals: RecordingPauseInterval[],
  atMs: number = Date.now()
): RecordingPauseInterval[] {
  if (intervals.length > 0) {
    const last = intervals[intervals.length - 1]!
    if (last.endedAtMs == null) return intervals
  }
  return [...intervals, { startedAtMs: atMs }]
}

export function endPauseInterval(
  intervals: RecordingPauseInterval[],
  atMs: number = Date.now()
): RecordingPauseInterval[] {
  if (intervals.length === 0) return intervals
  const last = intervals[intervals.length - 1]!
  if (last.endedAtMs != null) return intervals
  const out = [...intervals]
  out[out.length - 1] = { ...last, endedAtMs: atMs }
  return out
}

export function closeOpenPauseIntervals(
  intervals: RecordingPauseInterval[],
  atMs: number = Date.now()
): RecordingPauseInterval[] {
  if (intervals.length === 0) return intervals
  const last = intervals[intervals.length - 1]!
  if (last.endedAtMs != null) return intervals
  return endPauseInterval(intervals, atMs)
}

export function totalPausedSeconds(
  intervals: RecordingPauseInterval[],
  upToMs: number = Date.now()
): number {
  let sec = 0
  for (const iv of intervals) {
    const end = iv.endedAtMs ?? upToMs
    if (end > iv.startedAtMs) {
      sec += (end - iv.startedAtMs) / 1000
    }
  }
  return sec
}

export function segmentCrossesPause(
  t0Ms: number,
  t1Ms: number,
  pauses: RecordingPauseInterval[]
): boolean {
  if (pauses.length === 0 || t1Ms <= t0Ms) return false
  for (const p of pauses) {
    const pend = p.endedAtMs ?? Number.POSITIVE_INFINITY
    if (t0Ms < pend && t1Ms > p.startedAtMs) return true
  }
  return false
}

export function activeSegmentDurationSec(
  t0Ms: number,
  t1Ms: number,
  pauses: RecordingPauseInterval[]
): number {
  if (t1Ms <= t0Ms) return 0
  let activeMs = t1Ms - t0Ms
  for (const p of pauses) {
    const pend = p.endedAtMs ?? t1Ms
    const overlapStart = Math.max(t0Ms, p.startedAtMs)
    const overlapEnd = Math.min(t1Ms, pend)
    if (overlapEnd > overlapStart) {
      activeMs -= overlapEnd - overlapStart
    }
  }
  return Math.max(0, activeMs / 1000)
}

export type RecordingPauseSummary = {
  intervals: RecordingPauseInterval[]
  pauseCount: number
  pausedTimeSeconds: number
}

export function summarizeRecordingPauses(
  intervals: RecordingPauseInterval[],
  upToMs: number = Date.now()
): RecordingPauseSummary {
  const closed = closeOpenPauseIntervals(intervals, upToMs)
  return {
    intervals: closed,
    pauseCount: closed.length,
    pausedTimeSeconds: totalPausedSeconds(closed, upToMs),
  }
}
