'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getGoProBridge,
  isGoProMockEnabled,
  resetGoProBridge,
  setGoProMockEnabled,
} from '@/services/gopro/goproBridge'
import { importGoProMediaByPaths, importRideVideoFromGoPro, listGoProCameraMedia } from '@/services/gopro/importRideVideoFromGoPro'
import {
  readPreferredGoProDevice,
  writePreferredGoProDevice,
  type PreferredGoProDevice,
} from '@/services/gopro/goproPreferredDevice'
import type { GoProConnectionState, GoProDevice } from '@/services/gopro/goproTypes'
import type { LocalRideClip } from '@/services/gopro/localRideVideoStore'
import { OpenGoPro, type GoProCameraMediaItem } from '@/plugins/openGoPro'
import { Capacitor } from '@capacitor/core'

export type GoProLabLogEntry = {
  id: string
  at: number
  level: 'info' | 'ok' | 'error'
  message: string
}

function errMessage(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message.trim()) return e.message
  return fallback
}

/** Laboratorio: comandos manuales sin sincronizar con GPS de bajada. */
export function useGoProLab() {
  const [state, setState] = useState<GoProConnectionState>('idle')
  const [device, setDevice] = useState<GoProDevice | null>(null)
  const [devices, setDevices] = useState<GoProDevice[]>([])
  const [error, setError] = useState<string | null>(null)
  const [encoding, setEncoding] = useState(false)
  const [mockEnabled, setMockEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState<GoProLabLogEntry[]>([])
  const [preferred, setPreferred] = useState<PreferredGoProDevice | null>(null)
  const [lastClips, setLastClips] = useState<LocalRideClip[]>([])
  const [cameraMedia, setCameraMedia] = useState<GoProCameraMediaItem[]>([])
  const [selectedMediaPaths, setSelectedMediaPaths] = useState<string[]>([])
  const [permStatus, setPermStatus] = useState<{
    bluetoothConnect: boolean
    nearbyWifi: boolean
    fineLocation: boolean
    allOk: boolean
  } | null>(null)
  const [camStatus, setCamStatus] = useState<{
    batteryPercent: number
    wifiSsid: string
    paired: boolean
    wifiBound: boolean
    busy: boolean
  } | null>(null)
  const [downloadProgress, setDownloadProgress] = useState<{
    current: number
    total: number
  } | null>(null)

  const connectedRef = useRef(false)
  const encodingUnsubRef = useRef<(() => void) | null>(null)
  const downloadProgressUnsubRef = useRef<{ remove: () => Promise<void> } | null>(null)

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let cancelled = false
    void OpenGoPro.addListener('downloadProgress', (ev) => {
      if (cancelled) return
      setDownloadProgress({ current: ev.current, total: ev.total })
    }).then((handle) => {
      if (cancelled) void handle.remove()
      else downloadProgressUnsubRef.current = handle
    })
    return () => {
      cancelled = true
      void downloadProgressUnsubRef.current?.remove()
      downloadProgressUnsubRef.current = null
    }
  }, [])
  const shutterStartedAtRef = useRef(0)
  const shutterEndedAtRef = useRef(0)
  const sessionIdRef = useRef(`lab-${Date.now()}`)

  const pushLog = useCallback((level: GoProLabLogEntry['level'], message: string) => {
    setLog((prev) =>
      [
        { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now(), level, message },
        ...prev,
      ].slice(0, 40)
    )
  }, [])

  const attachEncodingListener = useCallback(() => {
    encodingUnsubRef.current?.()
    encodingUnsubRef.current = getGoProBridge().subscribeEncodingActive((active) => {
      setEncoding(active)
      setState((prev) => {
        if (!connectedRef.current) return prev
        if (prev === 'error' || prev === 'scanning' || prev === 'connecting') return prev
        return active ? 'recording' : 'ready'
      })
    })
  }, [])

  const hydrateFromNative = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return
    try {
      const s = await getGoProBridge().getSessionStatus?.()
      if (!s) return
      setCamStatus({
        batteryPercent: s.batteryPercent,
        wifiSsid: s.wifiSsid || '',
        paired: s.paired,
        wifiBound: s.wifiBound,
        busy: s.busy,
      })
      if (s.paired || s.wifiBound) {
        connectedRef.current = true
        setDevice({
          id: s.deviceId || 'native',
          name: s.wifiSsid || s.deviceName || 'GoPro',
        })
        setEncoding(Boolean(s.encoding))
        setState(s.encoding ? 'recording' : 'ready')
        attachEncodingListener()
      }
    } catch {
      /* plugin viejo */
    }
  }, [attachEncodingListener])

  const pollCamStatus = useCallback(async () => {
    if (!Capacitor.isNativePlatform() || !connectedRef.current) return
    try {
      const s = await getGoProBridge().getSessionStatus?.()
      if (!s) return
      setCamStatus({
        batteryPercent: s.batteryPercent,
        wifiSsid: s.wifiSsid || '',
        paired: s.paired,
        wifiBound: s.wifiBound,
        busy: s.busy,
      })
      if (s.encoding !== undefined) {
        setEncoding(Boolean(s.encoding))
        setState((prev) => {
          if (!connectedRef.current) return prev
          if (prev === 'error' || prev === 'scanning' || prev === 'connecting') return prev
          return s.encoding ? 'recording' : 'ready'
        })
      }
      if (!s.paired && !s.wifiBound) {
        connectedRef.current = false
        setDevice(null)
        setState('idle')
        setEncoding(false)
        pushLog('error', 'Se perdió el vínculo nativo con la GoPro (BLE/Wi‑Fi).')
      }
    } catch {
      /* ignore */
    }
  }, [pushLog])

  const refreshPerms = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return null
    try {
      const perms = await OpenGoPro.checkPermissionsStatus()
      setPermStatus({
        bluetoothConnect: perms.bluetoothConnect,
        nearbyWifi: perms.nearbyWifi,
        fineLocation: perms.fineLocation,
        allOk: perms.allOk,
      })
      return perms
    } catch {
      return null
    }
  }, [])

  const requestPerms = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return false
    pushLog('info', 'Solicitando permisos Android (Bluetooth + ubicación + Wi‑Fi cercano)…')
    try {
      const perms = await OpenGoPro.requestGoProPermissions()
      setPermStatus({
        bluetoothConnect: perms.bluetoothConnect,
        nearbyWifi: perms.nearbyWifi,
        fineLocation: perms.fineLocation,
        allOk: perms.allOk,
      })
      if (perms.allOk) {
        pushLog('ok', 'Permisos concedidos')
      } else {
        pushLog(
          'error',
          `Faltan permisos · BT:${perms.bluetoothConnect ? 'OK' : 'NO'} Loc:${perms.fineLocation ? 'OK' : 'NO'} WiFi cerca:${perms.nearbyWifi ? 'OK' : 'NO'}`,
        )
      }
      return perms.allOk
    } catch (e) {
      pushLog('error', errMessage(e, 'No se pudieron pedir permisos'))
      return false
    }
  }, [pushLog])

  const openPermSettings = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return
    pushLog('info', 'Abriendo Ajustes de la app…')
    try {
      await OpenGoPro.openAppPermissionSettings()
    } catch (e) {
      pushLog('error', errMessage(e, 'No se abrieron los ajustes'))
    }
  }, [pushLog])

  useEffect(() => {
    setMockEnabled(isGoProMockEnabled())
    setPreferred(readPreferredGoProDevice())
    void refreshPerms()
    void hydrateFromNative()
  }, [refreshPerms, hydrateFromNative])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const id = window.setInterval(() => {
      void pollCamStatus()
    }, 4000)
    return () => window.clearInterval(id)
  }, [pollCamStatus])

  const scan = useCallback(async () => {
    setBusy(true)
    setError(null)
    setDevices([])
    setState('scanning')
    if (Capacitor.isNativePlatform()) {
      await requestPerms()
    }
    pushLog('info', 'Buscando GoPro por Bluetooth…')
    try {
      const found: GoProDevice[] = []
      await getGoProBridge().scan((d) => {
        found.push(d)
        setDevices((prev) => (prev.some((x) => x.id === d.id) ? prev : [...prev, d]))
      })
      if (found.length === 0) {
        const msg = 'No se encontró ninguna GoPro. Enciéndela y activa Bluetooth.'
        setError(msg)
        pushLog('error', msg)
      } else {
        pushLog('ok', `Encontradas: ${found.map((d) => d.name).join(', ')}`)
      }
    } catch (e) {
      const msg = errMessage(e, 'No se pudo buscar cámaras')
      setError(msg)
      setState(connectedRef.current ? 'ready' : 'error')
      pushLog('error', msg)
    } finally {
      setBusy(false)
      if (connectedRef.current) setState((s) => (s === 'scanning' ? 'ready' : s))
      else setState((s) => (s === 'scanning' ? 'idle' : s))
    }
  }, [pushLog, requestPerms])

  const connect = useCallback(
    async (deviceId: string) => {
      setBusy(true)
      setError(null)
      setState('connecting')
      pushLog('info', `Conectando ${deviceId}…`)
      try {
        await getGoProBridge().stopScan()
        if (Capacitor.isNativePlatform()) {
          const ok = await requestPerms()
          if (!ok) {
            const msg =
              'Faltan permisos de Bluetooth, ubicación o dispositivos cercanos. Pulsa «Pedir permisos» o ábrelos en Ajustes.'
            setError(msg)
            pushLog('error', msg)
            setState('error')
            return false
          }
          pushLog(
            'info',
            'Tras BLE, Android abrirá «Agregar redes Wi‑Fi» para HERO13… Debes aceptar ese diálogo.',
          )
        }
        const next = await getGoProBridge().connect(deviceId, { withWifi: true })
        connectedRef.current = true
        shutterStartedAtRef.current = 0
        shutterEndedAtRef.current = 0
        sessionIdRef.current = `lab-${Date.now()}`
        setDevice(next)
        setState('ready')
        writePreferredGoProDevice({ id: next.id, name: next.name })
        setPreferred({ id: next.id, name: next.name, savedAt: Date.now() })
        attachEncodingListener()
        pushLog('ok', `Conectada: ${next.name} (BLE + Wi‑Fi AP)`)
        void pollCamStatus()
        return true
      } catch (e) {
        connectedRef.current = false
        setDevice(null)
        setState('error')
        const msg = errMessage(e, 'No se pudo conectar a la GoPro')
        setError(msg)
        pushLog('error', msg)
        return false
      } finally {
        setBusy(false)
      }
    },
    [pushLog, requestPerms, attachEncodingListener, pollCamStatus],
  )

  const reconnectPreferred = useCallback(async () => {
    const pref = readPreferredGoProDevice()
    if (!pref) {
      pushLog('error', 'No hay cámara guardada. Conecta una primero.')
      return false
    }
    return connect(pref.id)
  }, [connect, pushLog])

  const disconnect = useCallback(async () => {
    setBusy(true)
    pushLog('info', 'Desconectando…')
    try {
      encodingUnsubRef.current?.()
      encodingUnsubRef.current = null
      if (encoding) {
        try {
          await getGoProBridge().stopShutter()
        } catch {
          /* noop */
        }
      }
      await getGoProBridge().disconnect()
      pushLog('ok', 'Desconectada')
    } catch (e) {
      pushLog('error', errMessage(e, 'Error al desconectar'))
    } finally {
      connectedRef.current = false
      setEncoding(false)
      setDevice(null)
      setCamStatus(null)
      setState('idle')
      setBusy(false)
    }
  }, [encoding, pushLog])

  const startShutter = useCallback(async () => {
    if (!connectedRef.current) {
      pushLog('error', 'Conecta la GoPro antes de grabar.')
      return
    }
    setBusy(true)
    pushLog('info', 'Comando: start shutter')
    try {
      await getGoProBridge().startShutter()
      shutterStartedAtRef.current = Date.now()
      setEncoding(true)
      setState('recording')
      pushLog('ok', 'Obturador ON — cámara grabando')
    } catch (e) {
      const msg = errMessage(e, 'Falló start shutter')
      setError(msg)
      pushLog('error', msg)
    } finally {
      setBusy(false)
    }
  }, [pushLog])

  const stopShutter = useCallback(async () => {
    if (!connectedRef.current) return
    setBusy(true)
    pushLog('info', 'Comando: stop shutter')
    try {
      await getGoProBridge().stopShutter()
      shutterEndedAtRef.current = Date.now()
      setEncoding(false)
      setState('ready')
      pushLog('ok', 'Obturador OFF')
    } catch (e) {
      const msg = errMessage(e, 'Falló stop shutter')
      setError(msg)
      pushLog('error', msg)
    } finally {
      setBusy(false)
    }
  }, [pushLog])

  const downloadClips = useCallback(async () => {
    if (!connectedRef.current) {
      pushLog('error', 'Conecta la GoPro antes de descargar.')
      return []
    }
    setBusy(true)
    setDownloadProgress(null)
    pushLog('info', 'Descargando último clip (rango de sesión)…')
    try {
      if (encoding) {
        pushLog('info', 'Deteniendo obturador antes de descargar…')
        try {
          await getGoProBridge().stopShutter()
          setEncoding(false)
          setState('ready')
          await new Promise((r) => setTimeout(r, 2000))
        } catch {
          /* continue */
        }
      }
      const clips = await importRideVideoFromGoPro({
        rideSessionId: sessionIdRef.current,
        sinceEpochMs: shutterStartedAtRef.current || Date.now() - 15 * 60_000,
        untilEpochMs: shutterEndedAtRef.current || Date.now(),
      })
      setLastClips(clips)
      if (clips.length === 0) {
        pushLog('info', 'Sin clips nuevos en el rango de tiempo.')
      } else {
        pushLog('ok', `${clips.length} clip(s) copiados a la galería local`)
      }
      return clips
    } catch (e) {
      const msg = errMessage(e, 'Falló la descarga')
      setError(msg)
      pushLog('error', msg)
      return []
    } finally {
      setBusy(false)
      setDownloadProgress(null)
    }
  }, [encoding, pushLog])

  const refreshCameraMedia = useCallback(async () => {
    if (!connectedRef.current) {
      pushLog('error', 'Conecta la GoPro para ver su galería.')
      return []
    }
    setBusy(true)
    pushLog('info', 'Listando vídeos de la SD (GoPro)…')
    try {
      if (encoding) {
        pushLog('info', 'La cámara está grabando; detén REC para listar media.')
      }
      const items = await listGoProCameraMedia()
      setCameraMedia(items)
      setSelectedMediaPaths([])
      if (items.length === 0) {
        pushLog('info', 'No hay MP4 en la tarjeta SD.')
      } else {
        pushLog('ok', `${items.length} vídeo(s) en la GoPro`)
      }
      return items
    } catch (e) {
      const msg = errMessage(e, 'No se pudo listar la galería de la GoPro')
      setError(msg)
      pushLog('error', msg)
      return []
    } finally {
      setBusy(false)
      setDownloadProgress(null)
    }
  }, [encoding, pushLog])

  const toggleMediaPath = useCallback((path: string) => {
    setSelectedMediaPaths((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path],
    )
  }, [])

  const selectAllMedia = useCallback(() => {
    setSelectedMediaPaths(cameraMedia.map((m) => m.path))
  }, [cameraMedia])

  const clearMediaSelection = useCallback(() => {
    setSelectedMediaPaths([])
  }, [])

  const downloadSelectedMedia = useCallback(async () => {
    if (!connectedRef.current) {
      pushLog('error', 'Conecta la GoPro antes de descargar.')
      return []
    }
    if (selectedMediaPaths.length === 0) {
      pushLog('error', 'Selecciona al menos un vídeo de la lista.')
      return []
    }
    setBusy(true)
    setDownloadProgress(null)
    pushLog('info', `Descargando ${selectedMediaPaths.length} vídeo(s) seleccionados…`)
    try {
      if (encoding) {
        pushLog('info', 'Deteniendo obturador antes de descargar…')
        try {
          await getGoProBridge().stopShutter()
          setEncoding(false)
          setState('ready')
          await new Promise((r) => setTimeout(r, 2000))
        } catch {
          /* continue */
        }
      }
      const clips = await importGoProMediaByPaths({
        rideSessionId: sessionIdRef.current,
        paths: selectedMediaPaths,
      })
      setLastClips(clips)
      pushLog('ok', `${clips.length} vídeo(s) copiados a la galería local`)
      return clips
    } catch (e) {
      const msg = errMessage(e, 'Falló la descarga de los seleccionados')
      setError(msg)
      pushLog('error', msg)
      return []
    } finally {
      setBusy(false)
    }
  }, [encoding, pushLog, selectedMediaPaths])

  /** Prueba syncRidePhase nativo (como en una bajada real). */
  const testNativePhase = useCallback(
    async (kind: 'idle' | 'free_recording' | 'paused' | 'published_pre_gate' | 'published_live') => {
      if (!Capacitor.isNativePlatform()) {
        pushLog('error', 'syncRidePhase solo existe en el APK Android.')
        return
      }
      if (!connectedRef.current) {
        pushLog('error', 'Conecta la GoPro primero.')
        return
      }
      const map = {
        idle: {
          gpsRecording: false,
          gpsPaused: false,
          startGateCrossed: false,
          hasPublishedGates: false,
        },
        free_recording: {
          gpsRecording: true,
          gpsPaused: false,
          startGateCrossed: false,
          hasPublishedGates: false,
        },
        paused: {
          gpsRecording: true,
          gpsPaused: true,
          startGateCrossed: true,
          hasPublishedGates: false,
        },
        published_pre_gate: {
          gpsRecording: true,
          gpsPaused: false,
          startGateCrossed: false,
          hasPublishedGates: true,
        },
        published_live: {
          gpsRecording: true,
          gpsPaused: false,
          startGateCrossed: true,
          hasPublishedGates: true,
        },
      } as const
      const phase = map[kind]
      pushLog('info', `syncRidePhase → ${kind}`)
      try {
        await OpenGoPro.syncRidePhase(phase)
        pushLog('ok', `Fase nativa aplicada: ${kind}`)
      } catch (e) {
        pushLog('error', errMessage(e, 'syncRidePhase falló'))
      }
    },
    [pushLog],
  )

  const enableMock = useCallback(async () => {
    encodingUnsubRef.current?.()
    encodingUnsubRef.current = null
    connectedRef.current = false
    setDevice(null)
    setDevices([])
    setEncoding(false)
    setGoProMockEnabled(true)
    setMockEnabled(true)
    setError(null)
    setState('idle')
    pushLog('info', 'Mock activado (sin cámara física)')
    await scan()
  }, [pushLog, scan])

  const disableMock = useCallback(async () => {
    encodingUnsubRef.current?.()
    encodingUnsubRef.current = null
    connectedRef.current = false
    setDevice(null)
    setDevices([])
    setEncoding(false)
    setGoProMockEnabled(false)
    resetGoProBridge()
    setMockEnabled(false)
    setError(null)
    setState('idle')
    pushLog('info', 'Mock desactivado')
  }, [pushLog])

  const clearPreferred = useCallback(() => {
    writePreferredGoProDevice(null)
    setPreferred(null)
    pushLog('info', 'Cámara preferida borrada')
  }, [pushLog])

  useEffect(() => {
    return () => {
      encodingUnsubRef.current?.()
      void getGoProBridge().stopScan()
    }
  }, [])

  return {
    state,
    device,
    devices,
    error,
    encoding,
    busy,
    mockEnabled,
    log,
    preferred,
    lastClips,
    cameraMedia,
    selectedMediaPaths,
    camStatus,
    downloadProgress,
    isConnected: Boolean(device) && (state === 'ready' || state === 'recording'),
    isNative: Capacitor.isNativePlatform(),
    permStatus,
    refreshPerms,
    requestPerms,
    openPermSettings,
    pollCamStatus,
    scan,
    connect,
    reconnectPreferred,
    disconnect,
    startShutter,
    stopShutter,
    downloadClips,
    refreshCameraMedia,
    toggleMediaPath,
    selectAllMedia,
    clearMediaSelection,
    downloadSelectedMedia,
    testNativePhase,
    enableMock,
    disableMock,
    clearPreferred,
  }
}
