import { Capacitor } from '@capacitor/core'
import {
  downloadNativeMediaByPath,
  downloadNativeRideClips,
  listNativeCameraMedia,
  releaseNativeGoProMediaWifi,
} from './nativeGoProBridge'
import { saveLocalRideClips, type LocalRideClip } from './localRideVideoStore'
import type { GoProCameraMediaItem } from '@/plugins/openGoPro'

function toLocalClips(
  rideSessionId: string,
  attemptId: string | null | undefined,
  files: { path: string; name: string; size: number }[],
): LocalRideClip[] {
  const now = Date.now()
  return files.map((f, i) => ({
    id: `${rideSessionId}-${i}-${f.name}`,
    rideSessionId,
    attemptId: attemptId ?? null,
    name: f.name,
    path: f.path,
    webSrc: Capacitor.convertFileSrc(f.path.startsWith('file:') ? f.path : `file://${f.path}`),
    size: f.size,
    partIndex: i + 1,
    createdAt: now,
  }))
}

export async function importRideVideoFromGoPro(options: {
  rideSessionId: string
  attemptId?: string | null
  sinceEpochMs?: number
  untilEpochMs?: number
}): Promise<LocalRideClip[]> {
  if (!Capacitor.isNativePlatform()) return []
  const files = await downloadNativeRideClips({
    sinceEpochMs: options.sinceEpochMs,
    untilEpochMs: options.untilEpochMs,
  })
  const clips = toLocalClips(options.rideSessionId, options.attemptId, files)
  await saveLocalRideClips(clips)
  return clips
}

export async function listGoProCameraMedia(): Promise<GoProCameraMediaItem[]> {
  if (!Capacitor.isNativePlatform()) return []
  return listNativeCameraMedia()
}

export async function importGoProMediaByPaths(options: {
  rideSessionId: string
  paths: string[]
  attemptId?: string | null
}): Promise<LocalRideClip[]> {
  if (!Capacitor.isNativePlatform()) return []
  const files: { path: string; name: string; size: number }[] = []
  try {
    for (const path of options.paths) {
      const part = await downloadNativeMediaByPath(path)
      files.push(...part)
    }
  } finally {
    await releaseNativeGoProMediaWifi().catch(() => {})
  }
  const clips = toLocalClips(options.rideSessionId, options.attemptId, files)
  await saveLocalRideClips(clips)
  return clips
}
