import { Capacitor } from '@capacitor/core'
import {
  downloadNativeMediaByPath,
  downloadNativeRideClips,
  listNativeCameraMedia,
  releaseNativeGoProMediaWifi,
} from './nativeGoProBridge'
import { saveLocalRideClips, listLocalRideClips, type LocalRideClip } from './localRideVideoStore'
import { getAuthUserOrNull } from '@/lib/authSession'
import type { GoProCameraMediaItem } from '@/plugins/openGoPro'

function toLocalClips(
  rideSessionId: string,
  attemptId: string | null | undefined,
  files: { path: string; name: string; size: number }[],
  videoGpsOffsetMs?: number,
  ownerId?: string | null,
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
    ownerId: ownerId ?? null,
  }))
}

export async function importRideVideoFromGoPro(options: {
  rideSessionId: string
  attemptId?: string | null
  sinceEpochMs?: number
  untilEpochMs?: number
  videoGpsOffsetMs?: number
  onProgress?: (phase: 'download' | 'save', current: number, total: number) => void
}): Promise<LocalRideClip[]> {
  if (!Capacitor.isNativePlatform()) return []

  const authUser = await getAuthUserOrNull()

  // Deduplicación: si ya hay clips para esta sesión, no volver a descargar.
  try {
    const existing = await listLocalRideClips()
    const existingForSession = existing.filter((c) => c.rideSessionId === options.rideSessionId)
    if (existingForSession.length > 0) {
      options.onProgress?.('download', existingForSession.length, existingForSession.length)
      options.onProgress?.('save', existingForSession.length, existingForSession.length)
      // Ya se descargaron clips para esta sesión. Devolver los existentes.
      return existingForSession
    }
  } catch {
    // Si falla la lectura, continuar con la descarga.
  }

  const files = await downloadNativeRideClips({
    sinceEpochMs: options.sinceEpochMs,
    untilEpochMs: options.untilEpochMs,
  })

  // Validar clips descargados: filtrar archivos vacíos o inválidos.
  // También validar formato: solo archivos de vídeo (extensión + magic bytes).
  const extValidFiles = files.filter((f) => {
    if (f.size <= 0) return false
    if (!f.path || !f.name) return false
    const ext = f.name.split('.').pop()?.toLowerCase() ?? ''
    const validExts = ['mp4', 'mov', 'avi', 'mkv', 'm4v', '3gp']
    if (ext && !validExts.includes(ext)) return false
    return true
  })

  // Validación de magic bytes: leer los primeros 12 bytes del archivo.
  // Contenedores ISO (MP4/MOV/M4V) tienen 'ftyp' en bytes 4-7.
  // AVI tiene 'RIFF' en bytes 0-3.
  const magicValidFiles: typeof extValidFiles = []
  for (const f of extValidFiles) {
    try {
      const webSrc = Capacitor.convertFileSrc(f.path.startsWith('file:') ? f.path : `file://${f.path}`)
      const res = await fetch(webSrc, { headers: { Range: 'bytes=0-11' } })
      if (res.ok) {
        const buf = await res.arrayBuffer()
        const bytes = new Uint8Array(buf)
        // Verificar magic bytes.
        const isIso = bytes.length >= 8 &&
          bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70 // 'ftyp'
        const isRiff = bytes.length >= 4 &&
          bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 // 'RIFF'
        const isWebm = bytes.length >= 4 &&
          bytes[0] === 0x1A && bytes[1] === 0x45 && bytes[2] === 0xDF && bytes[3] === 0xA3 // EBML
        if (isIso || isRiff || isWebm) {
          magicValidFiles.push(f)
        } else if (bytes.length === 0) {
          // Archivo vacío o no se pudo leer → aceptar por extensión.
          magicValidFiles.push(f)
        }
        // Si no coincide ningún magic byte, rechazar.
      } else {
        // No se pudo leer → aceptar por extensión.
        magicValidFiles.push(f)
      }
    } catch {
      // Error de lectura → aceptar por extensión (fallback).
      magicValidFiles.push(f)
    }
  }
  const finalValidFiles = magicValidFiles.length > 0 ? magicValidFiles : extValidFiles

  options.onProgress?.('download', finalValidFiles.length, finalValidFiles.length)
  const clips = toLocalClips(options.rideSessionId, options.attemptId, finalValidFiles, options.videoGpsOffsetMs, authUser?.id)
  if (clips.length > 0) {
    options.onProgress?.('save', 0, clips.length)
    await saveLocalRideClips(clips)
    options.onProgress?.('save', clips.length, clips.length)
  }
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
  const authUser = await getAuthUserOrNull()
  const clips = toLocalClips(options.rideSessionId, options.attemptId, files, undefined, authUser?.id)
  await saveLocalRideClips(clips)
  return clips
}
