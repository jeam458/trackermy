'use client'

import { useEffect, useRef } from 'react'
import type { Dispatch, SetStateAction, MutableRefObject } from 'react'
import {
  GUARDDH_GUIDE_REPLAY_EVENT,
  GUARDDH_PET_REPLAY_TICK,
  type GuideReplayTelemetryDetail,
  type PetReplayTickDetail,
} from '@/lib/guide-ai/guideUiTelemetry'
import {
  inferPetMoodFromReplayAction,
  inferPetMoodFromReplayLive,
  publishGuidePetMood,
} from '@/lib/pet/guidePetBridge'
import type { GuideContext, GuideGpsHint, GuideSessionReplaySignal, GuideUiEvent } from '@/lib/guide-ai/types'
import { appendGuideCoachTurnMemory, type GuideCoachTurnMemoryEntry } from '@/lib/guide-ai/guideCoachTurnMemory'
import { buildAffectiveAugmentForLlm } from './helpers'
import type { GuideWorldStateController } from '@/lib/affective'
import { mapReactionMoodToToastType } from '@/lib/guide-ai/guideDashboardReactiveTurn'
import type { RiderGuidePayload } from '@/lib/riderGuide'
import { getReplaySegmentPlan } from '@/lib/replay/replaySegmentPlanClient'
import { buildReplayLiveCoachMessage, inferReplayMicroZone } from '@/lib/guide-ai/replayLiveCoach'
import {
  replayCoachSyncFromTick,
  replaySegmentBoundaryCrossed,
  replaySegmentIndexAtSync,
  replaySignalFromSync,
  type ReplayCoachSyncInput,
} from '@/lib/guide-ai/replayCoachSync'

interface UseGuideReplaySignalsParams {
  pathname: string
  userId: string | null
  contextualRouteId: string | null
  contextualAttemptId: string | null
  petClientHints: { gpsHint: GuideGpsHint; networkOnline: boolean | null }
  setExternalEvent: Dispatch<SetStateAction<RiderGuidePayload | null>>
  setMessageVisible: Dispatch<SetStateAction<boolean>>
  pageGuideContextRef: MutableRefObject<GuideContext | null>
  affectiveWorldRef: MutableRefObject<GuideWorldStateController>
  lastSpokenAtRef: MutableRefObject<number>
  spokenTitlesRef: MutableRefObject<string[]>
  coachTurnMemoryRef: MutableRefObject<GuideCoachTurnMemoryEntry[]>
}

const REPLAY_COACH_FALLBACK_SEC = 18
const REPLAY_MICRO_ZONE_INTERVAL_SEC = 8

function mergeCtxFromPage(
  snap: GuideContext | null,
  petClientHints: { gpsHint: GuideGpsHint; networkOnline: boolean | null }
): GuideContext | null {
  if (!snap) return null
  return {
    ...snap,
    gpsHint: petClientHints.gpsHint,
    networkOnline: petClientHints.networkOnline,
  }
}

function pushReplayCoachMessage(
  params: Pick<
    UseGuideReplaySignalsParams,
    'setExternalEvent' | 'setMessageVisible' | 'lastSpokenAtRef' | 'spokenTitlesRef' | 'coachTurnMemoryRef'
  >,
  msg: ReturnType<typeof buildReplayLiveCoachMessage>,
  label: string
) {
  if (!msg) return
  const dedupeKey = `${label}:${Math.floor(msg.syncElapsedSec * 10)}:${msg.title.toLowerCase()}`
  if (params.spokenTitlesRef.current.includes(dedupeKey)) return
  params.spokenTitlesRef.current = [...params.spokenTitlesRef.current.slice(-11), dedupeKey]
  params.lastSpokenAtRef.current = Date.now()
  params.setExternalEvent({
    mood: msg.mood,
    title: msg.title,
    subtitle: msg.subtitle,
    duration: msg.duration,
    source: 'navigation',
    toastType: mapReactionMoodToToastType(msg.mood),
  })
  appendGuideCoachTurnMemory(params.coachTurnMemoryRef, {
    trigger: 'data-refresh',
    label,
    coachTitle: msg.title,
    coachSubtitleSnippet: msg.subtitle.slice(0, 200),
  })
  params.setMessageVisible(true)
}

function appendSyncSignal(
  signals: GuideSessionReplaySignal[],
  sync: ReplayCoachSyncInput
): GuideSessionReplaySignal[] {
  const entry = replaySignalFromSync(sync)
  const last = signals[signals.length - 1]
  if (last?.action === 'tick') {
    return [...signals.slice(0, -1), entry].slice(-14)
  }
  return [...signals, entry].slice(-14)
}

export function useGuideReplaySignals(params: UseGuideReplaySignalsParams) {
  const {
    pathname,
    userId,
    contextualRouteId,
    contextualAttemptId,
    petClientHints,
    setExternalEvent,
    setMessageVisible,
    pageGuideContextRef,
    affectiveWorldRef,
    lastSpokenAtRef,
    spokenTitlesRef,
    coachTurnMemoryRef,
  } = params

  const sessionReplaySignalsRef = useRef<GuideSessionReplaySignal[]>([])
  const replayStructuralAtRef = useRef(0)
  const lastReplayCoachSegmentIndexRef = useRef(-1)
  const lastMicroZoneRef = useRef<ReturnType<typeof inferReplayMicroZone> | null>(null)
  const lastMicroZoneAtSecRef = useRef(-1)

  useEffect(() => {
    lastReplayCoachSegmentIndexRef.current = -1
    lastMicroZoneRef.current = null
    lastMicroZoneAtSecRef.current = -1
    sessionReplaySignalsRef.current = []
  }, [pathname, contextualRouteId, contextualAttemptId])

  useEffect(() => {
    const onReplay = (ev: Event) => {
      const raw = (ev as CustomEvent<GuideReplayTelemetryDetail>).detail
      if (!raw || typeof raw.action !== 'string') return
      if (!(pathname || '').includes('/dashboard/routes/attempt-replay')) return
      if (!userId) return

      const entry: GuideSessionReplaySignal = {
        kind: 'replay_signal',
        action: raw.action,
        elapsed_sec: raw.elapsed_sec,
        speed_kmh: raw.speed_kmh,
        altitude_m: raw.altitude_m,
        at: Date.now(),
      }
      sessionReplaySignalsRef.current = [...sessionReplaySignalsRef.current, entry].slice(-14)
      affectiveWorldRef.current.ingestReplayStructuralTail(sessionReplaySignalsRef.current)
      if (raw.action === 'play' || raw.action === 'pause' || raw.action === 'seek') {
        affectiveWorldRef.current.ingestAppTrigger(`replay.user.${raw.action}`, {
          elapsed_sec: raw.elapsed_sec,
        })
      }
      replayStructuralAtRef.current = Date.now()

      if (raw.action === 'seek') {
        const plan = contextualAttemptId ? getReplaySegmentPlan(contextualAttemptId) : null
        if (plan) {
          const idx = replaySegmentIndexAtSync(plan, raw.elapsed_sec)
          lastReplayCoachSegmentIndexRef.current = Math.max(-1, idx - 1)
        } else {
          const b = Math.floor(raw.elapsed_sec / REPLAY_COACH_FALLBACK_SEC)
          lastReplayCoachSegmentIndexRef.current = Math.max(-1, b - 1)
        }
        lastMicroZoneRef.current = null
        lastMicroZoneAtSecRef.current = raw.elapsed_sec
      }

      publishGuidePetMood({
        petMood: inferPetMoodFromReplayAction(
          raw.action,
          raw.speed_kmh,
          raw.altitude_m,
          raw.playing,
        ),
      })

      if (raw.action !== 'play') return

      const ctx = mergeCtxFromPage(pageGuideContextRef.current, petClientHints)
      if (!ctx) return
      const plan = contextualAttemptId ? getReplaySegmentPlan(contextualAttemptId) : null
      const sync: ReplayCoachSyncInput = {
        elapsedSec: raw.elapsed_sec,
        speedKmh: raw.speed_kmh,
        altitudeM: raw.altitude_m,
        gradePctEst: null,
        verticalMode: null,
        uphillPedalingLikely: false,
        playing: true,
      }
      sessionReplaySignalsRef.current = appendSyncSignal(sessionReplaySignalsRef.current, sync)
      const msg = buildReplayLiveCoachMessage(ctx, sync, plan, { forceSegmentIntro: true })
      pushReplayCoachMessage(
        { setExternalEvent, setMessageVisible, lastSpokenAtRef, spokenTitlesRef, coachTurnMemoryRef },
        msg,
        'replay:play_intro'
      )
    }

    window.addEventListener(GUARDDH_GUIDE_REPLAY_EVENT, onReplay as EventListener)
    return () => window.removeEventListener(GUARDDH_GUIDE_REPLAY_EVENT, onReplay as EventListener)
  }, [
    pathname,
    userId,
    contextualRouteId,
    contextualAttemptId,
    petClientHints,
    setExternalEvent,
    setMessageVisible,
    affectiveWorldRef,
    lastSpokenAtRef,
    spokenTitlesRef,
    coachTurnMemoryRef,
  ])

  useEffect(() => {
    const onPetReplayTick = (ev: Event) => {
      const raw = (ev as CustomEvent<PetReplayTickDetail>).detail
      if (!raw) return
      if (!(pathname || '').includes('/dashboard/routes/attempt-replay')) return
      if (!userId) return

      const sync = replayCoachSyncFromTick(raw)
      publishGuidePetMood({
        petMood: inferPetMoodFromReplayLive(raw.playing, raw.speed_kmh, raw.altitude_m, {
          vertical_mode: raw.vertical_mode ?? null,
          uphill_pedaling_likely: raw.uphill_pedaling_likely,
        }),
      })

      if (raw.playing) {
        sessionReplaySignalsRef.current = appendSyncSignal(sessionReplaySignalsRef.current, sync)
        affectiveWorldRef.current.ingestReplayTick(raw)
      }

      if (!raw.playing) return
      if (!Number.isFinite(sync.elapsedSec) || sync.elapsedSec < 2) return
      if (typeof document !== 'undefined' && document.hidden) return

      const ctx = mergeCtxFromPage(pageGuideContextRef.current, petClientHints)
      if (!ctx) return

      const plan = contextualAttemptId ? getReplaySegmentPlan(contextualAttemptId) : null

      if (plan) {
        const { crossed, segmentIndex } = replaySegmentBoundaryCrossed(
          plan,
          sync.elapsedSec,
          lastReplayCoachSegmentIndexRef.current
        )
        if (crossed) {
          lastReplayCoachSegmentIndexRef.current = segmentIndex
          const msg = buildReplayLiveCoachMessage(ctx, sync, plan)
          pushReplayCoachMessage(
            { setExternalEvent, setMessageVisible, lastSpokenAtRef, spokenTitlesRef, coachTurnMemoryRef },
            msg,
            `replay:segment:${segmentIndex}`
          )
          const segAt = plan.segments.find((s) => s.index === segmentIndex) ?? null
          lastMicroZoneRef.current = inferReplayMicroZone(sync, segAt)
          lastMicroZoneAtSecRef.current = sync.elapsedSec
          return
        }
      } else {
        const segmentIndex = Math.floor(sync.elapsedSec / REPLAY_COACH_FALLBACK_SEC)
        if (segmentIndex > lastReplayCoachSegmentIndexRef.current) {
          lastReplayCoachSegmentIndexRef.current = segmentIndex
          const msg = buildReplayLiveCoachMessage(ctx, sync, plan)
          pushReplayCoachMessage(
            { setExternalEvent, setMessageVisible, lastSpokenAtRef, spokenTitlesRef, coachTurnMemoryRef },
            msg,
            `replay:segment:${segmentIndex}`
          )
          lastMicroZoneAtSecRef.current = sync.elapsedSec
          return
        }
      }

      const segEntry = plan
        ? plan.segments.find((s) => s.index === replaySegmentIndexAtSync(plan, sync.elapsedSec)) ?? null
        : null
      const zone = inferReplayMicroZone(sync, segEntry)
      const elapsedSinceMicro = sync.elapsedSec - lastMicroZoneAtSecRef.current
      const zoneChanged = zone !== lastMicroZoneRef.current
      if (!zoneChanged && elapsedSinceMicro < REPLAY_MICRO_ZONE_INTERVAL_SEC) return
      if (zoneChanged && elapsedSinceMicro < 3) return

      lastMicroZoneRef.current = zone
      lastMicroZoneAtSecRef.current = sync.elapsedSec
      const msg = buildReplayLiveCoachMessage(ctx, sync, plan, { microZone: zone })
      pushReplayCoachMessage(
        { setExternalEvent, setMessageVisible, lastSpokenAtRef, spokenTitlesRef, coachTurnMemoryRef },
        msg,
        `replay:micro:${zone}:${Math.floor(sync.elapsedSec)}`
      )
    }

    window.addEventListener(GUARDDH_PET_REPLAY_TICK, onPetReplayTick as EventListener)
    return () => window.removeEventListener(GUARDDH_PET_REPLAY_TICK, onPetReplayTick as EventListener)
  }, [
    pathname,
    userId,
    petClientHints,
    contextualRouteId,
    contextualAttemptId,
    setExternalEvent,
    setMessageVisible,
    affectiveWorldRef,
    lastSpokenAtRef,
    spokenTitlesRef,
    coachTurnMemoryRef,
  ])

  return { sessionReplaySignalsRef, replayStructuralAtRef }
}
