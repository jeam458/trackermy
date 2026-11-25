import { Capacitor } from '@capacitor/core'
import {
  downloadNativeInsta360RideClips,
  downloadNativeInsta360MediaByPath,
  releaseNativeInsta360MediaWifi,
} from './nativeInsta360Bridge'
import { saveLocalRideClips, listLocalRideClips, type LocalRideClip } from '../gopro/localRideVideoStore'

function toLocalClips(
  rideSessionId: string,
  attemptId: string | null | undefined,
  files: { path: string; name: string; size: number }[],
  videoGpsOffsetMs?: number,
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
    videoGpsOffsetMs,
  }))
}

export async function importRideVideoFromInsta360(options: {
  rideSessionId: string
  attemptId?: string | null
  sinceEpochMs?: number
  untilEpochMs?: number
  videoGpsOffsetMs?: number
  onProgress?: (phase: 'download' | 'save', current: number, total: number) => void,
}): Promise<LocalRideClip[]> {
  if (!Capacitor.isNativePlatform()) return []

  try {
    const existing = await listLocalRideClips()
    const existingForSession = existing.filter((c) => c.rideSessionId === options.rideSessionId)
    if (existingForSession.length > 0) {
      options.onProgress?.('download', existingForSession.length, existingForSession.length)
      options.onProgress?.('save', existingForSession.length, existingForSession.length)
      return existingForSession
    }
  } catch {
    /* continuar con la descarga */
  }

  const files = await downloadNativeInsta360RideClips({
    sinceEpochMs: options.sinceEpochMs,
    untilEpochMs: options.untilEpochMs,
  })

  const extValidFiles = files.filter((f) => {
    if (f.size <= 0) return false
    if (!f.path || !f.name) return false
    const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
    const validExts = ['mp4', 'mov', 'avi', 'mkv', 'm4v', '3gp', 'insv']
    if (ext && !validExts.includes(ext)) return false
    return true
  })

  const magicValidFiles: typeof extValidFiles = []
  for (const f of extValidFiles) {
    try {
      const webSrc = Capacitor.convertFileSrc(f.path.startsWith('file:') ? f.path : `file://${f.path}`)
      const res = await fetch(webSrc, { headers: { Range: 'bytes=0-11' } })
      if (res.ok) {
        const buf = await res.arrayBuffer()
        const bytes = new Uint8Array(buf)
        const isIso = bytes.length >= 8 &&
          bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70
        const isRiff = bytes.length >= 4 &&
          bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
        const isWebm = bytes.length >= 4 &&
          bytes[0] === 0x1A && bytes[1] === 0x45 && bytes[2] === 0xDF && bytes[3] === 0xA3
        const isInsv = bytes.length >= 4 &&
          bytes[0] === 0x49 && bytes[1] === 0x4E && bytes[2] === 0x53 && bytes[3] === 0x56
        if (isIso || isRiff || isWebm || isInsv) {
          magicValidFiles.push(f)
        } else if (bytes.length === 0) {
          magicValidFiles.push(f)
        }
      } else {
        magicValidFiles.push(f)
      }
    } catch {
      magicValidFiles.push(f)
    }
  }
  const finalValidFiles = magicValidFiles.length > 0 ? magicValidFiles : extValidFiles

  options.onProgress?.('download', finalValidFiles.length, finalValidFiles.length)
  const clips = toLocalClips(options.rideSessionId, options.attemptId, finalValidFiles, options.videoGpsOffsetMs)
  if (clips.length > 0) {
    options.onProgress?.('save', 0, clips.length)
    await saveLocalRideClips(clips)
    options.onProgress?.('save', clips.length, clips.length)
  }
  return clips
}

export async function listInsta360CameraMedia(): Promise<
  { path: string; name: string; folder: string; size: number; createdAtMs: number; modifiedAtMs: number }[]
> {
  if (!Capacitor.isNativePlatform()) return []
  // Reusar el listado nativo de Insta360
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { listNativeInsta360CameraMedia } = require('./nativeInsta360Bridge')
  return listNativeInsta360CameraMedia()
}

export async function importInsta360MediaByPaths(options: {
  rideSessionId: string
  paths: string[]
  attemptId?: string | null
}): Promise<LocalRideClip[]> {
  if (!Capacitor.isNativePlatform()) return []
  const files: { path: string; name: string; size: number }[] = []
  try {
    for (const path of options.paths) {
      const part = await downloadNativeInsta360MediaByPath(path)
      files.push(...part)
    }
  } finally {
    await releaseNativeInsta360MediaWifi().catch(() => {})
  }
  const clips = toLocalClips(options.rideSessionId, options.attemptId, files)
  await saveLocalRideClips(clips)
  return clips
}
