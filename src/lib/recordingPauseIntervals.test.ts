import {
  activeSegmentDurationSec,
  segmentCrossesPause,
  totalPausedSeconds,
} from '@/lib/recordingPauseIntervals'
import type { RecordingPauseInterval } from '@/lib/recordingPauseIntervals'

describe('recordingPauseIntervals', () => {
  const pauses: RecordingPauseInterval[] = [
    { startedAtMs: 10_000, endedAtMs: 25_000 },
  ]

  it('calculates total paused seconds', () => {
    expect(totalPausedSeconds(pauses, 30_000)).toBe(15)
  })

  it('detects segment crossing pause', () => {
    expect(segmentCrossesPause(5_000, 12_000, pauses)).toBe(true)
    expect(segmentCrossesPause(26_000, 30_000, pauses)).toBe(false)
  })

  it('subtracts pause overlap from segment duration', () => {
    expect(activeSegmentDurationSec(5_000, 30_000, pauses)).toBe(10)
  })
})
