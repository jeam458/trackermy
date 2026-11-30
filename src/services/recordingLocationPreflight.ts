import { Capacitor } from '@capacitor/core'
import { backgroundGeolocation } from '@/services/backgroundGeolocationPlugin'
import { PattRide, type PattRideLocationStatus } from '@/plugins/pattRide'

export type LocationPreflightResult =
  | {
      ok: true
      /** Hay permisos y servicios activos, pero el primer fix aún no llegó. */
      degraded?: boolean
      message?: string
      lastKnown?: QuickPositionFix | null
    }
  | {
      ok: false
      message: string
      /** Abrir ajustes de la app (permiso denegado). */
      openSettings?: boolean
      /** Abrir ajustes de ubicación del sistema (GPS apagado). */
      openLocationSettings?: boolean
    }

export type QuickPositionFix = {
  latitude: number
  longitude: number
  /** Precisión horizontal reportada por el dispositivo (m), si existe. */
  accuracy: number | null
  /** epoch ms; permite descartar posiciones demasiado viejas. */
  timestamp?: number
  source?: 'web' | 'last-known' | 'cache'
}

const LAST_FIX_STORAGE_KEY = 'blu3:last-gps-fix:v1'
const LAST_KNOWN_MAX_AGE_MS = 2 * 60_000
const CACHE_MAX_AGE_MS = 10 * 60_000
const QUICK_FIX_TIMEOUT_MS = 8_000
/** La grabación sigue buscando después; no hace falta retener al ciclista. */
const PREFLIGHT_FIX_WAIT_MS = 3_500
const PERMISSION_WAIT_MS = 20_000

let preflightInFlight: Promise<LocationPreflightResult> | null = null
let lastPreflight: { at: number; result: LocationPreflightResult } | null = null

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function readCachedFix(): QuickPositionFix | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(LAST_FIX_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<QuickPositionFix>
    if (!isFiniteNumber(parsed.latitude) || !isFiniteNumber(parsed.longitude)) return null
    return {
      latitude: parsed.latitude,
      longitude: parsed.longitude,
      accuracy: isFiniteNumber(parsed.accuracy) ? parsed.accuracy : null,
      timestamp: isFiniteNumber(parsed.timestamp) ? parsed.timestamp : undefined,
      source: 'cache',
    }
  } catch {
    return null
  }
}

function rememberFix(fix: QuickPositionFix): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      LAST_FIX_STORAGE_KEY,
      JSON.stringify({
        latitude: fix.latitude,
        longitude: fix.longitude,
        accuracy: fix.accuracy,
        timestamp: fix.timestamp ?? Date.now(),
      })
    )
  } catch {
    /* almacenamiento lleno o bloqueado */
  }
}

function isFresh(fix: QuickPositionFix | null, maxAgeMs: number): boolean {
  if (!fix || !isFiniteNumber(fix.timestamp)) return false
  const age = Date.now() - fix.timestamp
  return age >= 0 && age <= maxAgeMs
}

function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const maybe = error as { code?: number; message?: string }
  return maybe.code === 1 || /permission|denied|denegad|not_authorized/i.test(maybe.message ?? '')
}

function isServiceNotRunningError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return /service not running/i.test(message)
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

/** Lectura web/nativa del WebView. */
function getWebPosition(timeoutMs = QUICK_FIX_TIMEOUT_MS): Promise<QuickPositionFix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocalización no disponible'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const fix: QuickPositionFix = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy:
            pos.coords.accuracy != null && Number.isFinite(pos.coords.accuracy)
              ? pos.coords.accuracy
              : null,
          timestamp: Number.isFinite(pos.timestamp) ? pos.timestamp : Date.now(),
          source: 'web',
        }
        rememberFix(fix)
        resolve(fix)
      },
      reject,
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 }
    )
  })
}

/** Última posición conocida por Android (GPS o red). */
async function getNativeLastKnown(): Promise<QuickPositionFix | null> {
  if (!Capacitor.isNativePlatform()) return null
  try {
    const last = await PattRide.getLastKnownLocation()
    if (
      !last.found ||
      !isFiniteNumber(last.latitude) ||
      !isFiniteNumber(last.longitude)
    ) {
      return null
    }
    return {
      latitude: last.latitude,
      longitude: last.longitude,
      accuracy: isFiniteNumber(last.accuracy) ? last.accuracy : null,
      timestamp: isFiniteNumber(last.timestamp) ? last.timestamp : undefined,
      source: 'last-known',
    }
  } catch {
    return null
  }
}

async function getLocationStatus(): Promise<PattRideLocationStatus | null> {
  if (!Capacitor.isNativePlatform()) return null
  try {
    return await PattRide.getLocationStatus()
  } catch {
    return null
  }
}

type WatcherWaitResult = {
  fix: QuickPositionFix | null
  denied: boolean
  locationDisabled: boolean
}

/**
 * Espera un fix con el mismo plugin que usa la grabación.
 * Si el servicio aún no está enlazado (arranque en frío), reintenta en vez de
 * rendirse y mandar al usuario a ajustes.
 */
async function waitForWatcherFix(
  timeoutMs: number,
  requestPermissions: boolean
): Promise<WatcherWaitResult> {
  return new Promise((resolve) => {
    let finished = false
    let watcherId: string | null = null
    let timer: number | null = null

    const cleanup = async () => {
      if (!watcherId) return
      const id = watcherId
      watcherId = null
      try {
        await backgroundGeolocation.removeWatcher({ id })
      } catch {
        /* noop */
      }
    }

    const finish = async (result: WatcherWaitResult) => {
      if (finished) return
      finished = true
      if (timer != null) window.clearTimeout(timer)
      await cleanup()
      resolve(result)
    }

    const addWatcher = async (attempt = 0): Promise<void> => {
      try {
        const id = await backgroundGeolocation.addWatcher(
          {
            requestPermissions,
            stale: false,
            backgroundMessage:
              'Downhill Tracker registra la bajada incluso con la pantalla apagada.',
            backgroundTitle: 'GPS activo — Downhill Tracker',
            distanceFilter: 0,
          },
          (location, error) => {
            if (finished) return
            if (error) {
              if (error.code === 'NOT_AUTHORIZED') {
                const disabled = /location services disabled|ubicaci[oó]n.*desactivad/i.test(
                  error.message ?? ''
                )
                void finish({ fix: null, denied: !disabled, locationDisabled: disabled })
              }
              return
            }
            if (location) {
              const fix: QuickPositionFix = {
                latitude: location.latitude,
                longitude: location.longitude,
                accuracy:
                  location.accuracy != null && Number.isFinite(location.accuracy)
                    ? location.accuracy
                    : null,
                timestamp:
                  location.time != null && Number.isFinite(location.time)
                    ? location.time
                    : Date.now(),
                source: 'web',
              }
              rememberFix(fix)
              void finish({ fix, denied: false, locationDisabled: false })
            }
          }
        )
        watcherId = id
        // El callback pudo llegar antes de que la promesa resolviera.
        if (finished) await cleanup()
      } catch (error) {
        if (attempt < 2 && isServiceNotRunningError(error)) {
          await delay(350)
          if (!finished) return addWatcher(attempt + 1)
          return
        }
        if (isPermissionDeniedError(error)) {
          void finish({ fix: null, denied: true, locationDisabled: false })
          return
        }
        const disabled = /location services disabled|ubicaci[oó]n.*desactivad/i.test(
          error instanceof Error ? error.message : String(error ?? '')
        )
        // Servicio no disponible u otro fallo: no bloquear; que decida el caller.
        void finish({ fix: null, denied: false, locationDisabled: disabled })
      }
    }

    timer = window.setTimeout(() => {
      void finish({ fix: null, denied: false, locationDisabled: false })
    }, timeoutMs)

    void addWatcher()
  })
}

/**
 * Lectura rápida para distancia al partidor / vista previa en mapa.
 * Intenta un fix fresco; si no hay señal usa la última posición nativa o la
 * guardada en caché, en vez de dejar la pantalla sin referencia.
 */
export async function getQuickPosition(): Promise<QuickPositionFix> {
  const lastKnown = await getNativeLastKnown()
  const cached = readCachedFix()

  // Posición reciente: úsala ya para centrar el mapa sin esperar al primer fix.
  if (isFresh(lastKnown, 30_000)) return lastKnown!
  if (isFresh(cached, 30_000)) return cached!

  try {
    return await getWebPosition(QUICK_FIX_TIMEOUT_MS)
  } catch (error) {
    if (isPermissionDeniedError(error)) throw error

    if (isFresh(lastKnown, LAST_KNOWN_MAX_AGE_MS)) return lastKnown!

    if (isFresh(cached, CACHE_MAX_AGE_MS)) return cached!

    throw error
  }
}

function webPreflight(): Promise<LocationPreflightResult> {
  return getQuickPosition()
    .then((fix) => ({ ok: true as const, lastKnown: fix }))
    .catch((error: unknown) => {
      if (isPermissionDeniedError(error)) {
        return {
          ok: false as const,
          message:
            'Permiso de ubicación denegado. Concede ubicación a la app para registrar la bajada.',
          openSettings: true,
        }
      }
      return {
        ok: false as const,
        message:
          'No se pudo obtener tu posición. Permite el acceso a ubicación y comprueba que el GPS esté activo.',
      }
    })
}

async function nativePreflight(): Promise<LocationPreflightResult> {
  const status = await getLocationStatus()

  // GPS/servicios apagados: abrir ajustes del sistema, no los de la app.
  if (status && !status.servicesEnabled) {
    return {
      ok: false,
      message:
        'La ubicación del sistema está apagada. Actívala en Ajustes > Ubicación; la GoPro puede grabar, pero sin GPS no habrá trazado.',
      openLocationSettings: true,
    }
  }

  // Servicios activos pero GPS de alta precisión apagado: se puede seguir con
  // ubicación por red, aunque el trazado será menos preciso. Avisamos sin bloquear.
  let providerWarning: string | undefined
  if (status && status.servicesEnabled && !status.gpsProviderEnabled) {
    if (!status.networkProviderEnabled) {
      return {
        ok: false,
        message:
          'El GPS del dispositivo está apagado. Actívalo en Ajustes > Ubicación para registrar un trazado preciso.',
        openLocationSettings: true,
      }
    }
    providerWarning =
      'GPS de alta precisión apagado; usando ubicación aproximada por red. Activa el GPS para un trazado exacto.'
  }

  const hasPermission = !status || status.fine || status.coarse

  if (!hasPermission) {
    const asked = await waitForWatcherFix(PERMISSION_WAIT_MS, true)
    if (asked.fix) {
      return {
        ok: true,
        degraded: Boolean(providerWarning),
        message: providerWarning,
        lastKnown: asked.fix,
      }
    }
    if (asked.locationDisabled) {
      return {
        ok: false,
        message:
          'La ubicación del sistema está apagada. Actívala en Ajustes > Ubicación; la GoPro puede grabar, pero sin GPS no habrá trazado.',
        openLocationSettings: true,
      }
    }
    if (asked.denied) {
      return {
        ok: false,
        message:
          'Permiso de ubicación denegado. Concede ubicación a la app (y “siempre” si Android lo pide) para registrar la bajada.',
        openSettings: true,
      }
    }

    const afterAsk = await getLocationStatus()
    if (afterAsk && !afterAsk.fine && !afterAsk.coarse) {
      return {
        ok: false,
        message:
          'Permiso de ubicación no concedido. Actívalo en Ajustes > Apps > BLU3 > Permisos > Ubicación.',
        openSettings: true,
      }
    }
  }

  // Plan B inmediato: última posición conocida del sistema.
  const lastKnown = await getNativeLastKnown()
  if (isFresh(lastKnown, 15_000)) {
    rememberFix(lastKnown!)
    return {
      ok: true,
      degraded: Boolean(providerWarning),
      message: providerWarning,
      lastKnown,
    }
  }
  if (isFresh(lastKnown, LAST_KNOWN_MAX_AGE_MS)) {
    rememberFix(lastKnown!)
    return {
      ok: true,
      degraded: true,
      message: providerWarning
        ? `${providerWarning} Usando la última posición conocida mientras llega señal.`
        : 'GPS activo, usando la última posición conocida mientras llega señal. La grabación iniciará igual.',
      lastKnown,
    }
  }

  // Plan B: fix fresco del WebView y watcher nativo en paralelo.
  const [webResult, watcherResult] = await Promise.all([
    getWebPosition(PREFLIGHT_FIX_WAIT_MS).then(
      (fix) => ({ fix, error: null as unknown }),
      (error: unknown) => ({ fix: null, error })
    ),
    waitForWatcherFix(PREFLIGHT_FIX_WAIT_MS, false),
  ])

  const freshFix = webResult.fix ?? watcherResult.fix
  if (freshFix) {
    rememberFix(freshFix)
    return {
      ok: true,
      degraded: Boolean(providerWarning),
      message: providerWarning,
      lastKnown: freshFix,
    }
  }

  if (watcherResult.locationDisabled) {
    return {
      ok: false,
      message:
        'La ubicación del sistema está apagada. Actívala en Ajustes > Ubicación; la GoPro puede grabar, pero sin GPS no habrá trazado.',
      openLocationSettings: true,
    }
  }

  if (watcherResult.denied || isPermissionDeniedError(webResult.error)) {
    return {
      ok: false,
      message:
        'Permiso de ubicación denegado. Concede ubicación a la app para registrar la bajada.',
      openSettings: true,
    }
  }

  const cached = readCachedFix()
  if (isFresh(cached, LAST_KNOWN_MAX_AGE_MS)) {
    return {
      ok: true,
      degraded: true,
      message: providerWarning
        ? `${providerWarning} Usando la última posición conocida mientras llega señal.`
        : 'GPS activo, usando la última posición conocida mientras llega señal. La grabación iniciará igual.',
      lastKnown: cached,
    }
  }

  // Permisos y servicios correctos, pero aún sin fix. NO bloquear la bajada.
  return {
    ok: true,
    degraded: true,
    message: providerWarning
      ? `${providerWarning} La grabación iniciará igual y seguirá buscando señal.`
      : 'GPS activo pero todavía sin señal. La grabación iniciará igual y seguirá buscando; mantén el teléfono al aire libre.',
    lastKnown: null,
  }
}

/**
 * Comprueba permisos y obtiene un fix antes de grabar. En nativo usa el mismo plugin
 * que la grabación en segundo plano para alinear permisos y notificación.
 *
 * Importante: un timeout de señal NO es un permiso denegado. Si los permisos y los
 * servicios están bien, devuelve ok con `degraded` para no perder la bajada.
 */
export async function ensureLocationForRecording(): Promise<LocationPreflightResult> {
  if (!Capacitor.isNativePlatform()) return webPreflight()
  if (preflightInFlight) return preflightInFlight
  if (lastPreflight && Date.now() - lastPreflight.at < 8_000) {
    return lastPreflight.result
  }

  preflightInFlight = nativePreflight()
    .then((result) => {
      // No cachear denegaciones: el usuario puede conceder el permiso y reintentar.
      if (result.ok) lastPreflight = { at: Date.now(), result }
      return result
    })
    .finally(() => {
      preflightInFlight = null
    })
  return preflightInFlight
}

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

export async function openAppLocationSettings(): Promise<void> {
  await backgroundGeolocation.openSettings()
}

export async function openSystemLocationSettings(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return
  try {
    await PattRide.openLocationSettings()
  } catch {
    /* noop */
  }
}
