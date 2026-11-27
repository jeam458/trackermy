'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import {
  getActiveCameraBridge,
  importRideVideoFromCamera,
  requestCameraPermissions,
  syncRidePhaseWithCamera,
} from '@/services/camera/cameraManager'
import {
  isGoProMockEnabled,
  resetGoProBridge,
  setGoProMockEnabled,
} from '@/services/gopro/goproBridge'
import { shouldGoProShutterBeActive } from '@/services/gopro/goproShutterPolicy'
import { computeVideoGpsOffsetMs } from '@/services/gopro/computeVideoGpsOffsetMs'
import {
  readPreferredGoProDevice,
  writePreferredGoProDevice,
} from '@/services/gopro/goproPreferredDevice'
import type { GoProConnectionState, GoProDevice, GoProRidePhase } from '@/services/gopro/goproTypes'

export type GoProClipWindow = {
  startedAtMs: number
  endedAtMs: number | null
}

function errMessage(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message.trim()) return e.message
  return fallback
}

export function useGoProSession(
  phase: GoProRidePhase,
  options?: {
    /** STOP en GoPro mientras BLU3 graba → pausa GPS */
    onRemotePause?: () => void
    /** REC en GoPro con BLU3 en pausa → reanuda GPS */
    onRemoteResume?: () => void
    /** REC en GoPro sin GPS activo → arranca grabación de ubicaciones */
    onRemoteStartRecording?: () => void
    /** STOP en GoPro tras cruzar la meta → descargar vídeo */
    onRemoteStopRecording?: () => void
  },
) {
  const [state, setState] = useState<GoProConnectionState>('idle')
  const [device, setDevice] = useState<GoProDevice | null>(null)
  const [devices, setDevices] = useState<GoProDevice[]>([])
  const [error, setError] = useState<string | null>(null)
  const [encoding, setEncoding] = useState(false)
  const [mockEnabled, setMockEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [clipCount, setClipCount] = useState(0)

  const phaseRef = useRef(phase)
  phaseRef.current = phase
  const connectedRef = useRef(false)
  const desiredShutterRef = useRef(false)
  const shutterInFlightRef = useRef(false)
  const pendingShutterSyncRef = useRef(false)
  const encodingUnsubRef = useRef<(() => void) | null>(null)
  const lastAppShutterAtRef = useRef(0)
  const ignoreNextEncodingEventRef = useRef(false)
  const awaitingCameraStopRef = useRef(false)
  const shutterStartedAtRef = useRef(0)
  const shutterEndedAtRef = useRef<number | null>(null)
  const clipWindowsRef = useRef<GoProClipWindow[]>([])
  const lastEncodingRef = useRef(false)
  const remoteCbsRef = useRef(options)
  remoteCbsRef.current = options

  useEffect(() => {
    setMockEnabled(isGoProMockEnabled())
  }, [])

  const noteEncodingTransition = useCallback((active: boolean) => {
    const prev = lastEncodingRef.current
    if (prev === active) return
    lastEncodingRef.current = active
    const now = Date.now()
    if (active) {
      clipWindowsRef.current = [
        ...clipWindowsRef.current,
        { startedAtMs: now, endedAtMs: null },
      ]
      if (shutterStartedAtRef.current === 0) shutterStartedAtRef.current = now
      setClipCount(clipWindowsRef.current.length)
    } else {
      const wins = clipWindowsRef.current
      const last = wins[wins.length - 1]
      if (last && last.endedAtMs == null) {
        last.endedAtMs = now
        clipWindowsRef.current = [...wins]
      }
      shutterEndedAtRef.current = now
      setClipCount(clipWindowsRef.current.filter((w) => w.endedAtMs != null).length)
    }
  }, [])

  const handleRemoteEncoding = useCallback((active: boolean) => {
    // Tras un STOP de la app, un REC tardío de la cámara no debe abrir otra bajada.
    if (active && awaitingCameraStopRef.current) return
    if (!active) awaitingCameraStopRef.current = false
    console.debug('[GoPro] encoding event', active, {
      gpsRecording: phaseRef.current.gpsRecording,
      gpsPaused: phaseRef.current.gpsPaused,
    })
    setEncoding(active)
    setState((prev) => {
      if (!connectedRef.current) return prev
      if (prev === 'error' || prev === 'scanning' || prev === 'connecting') return prev
      return active ? 'recording' : 'ready'
    })
    noteEncodingTransition(active)

    // Ignorar solo ecos REC de un comando de la app. Un STOP físico nunca se descarta.
    if (active && Date.now() - lastAppShutterAtRef.current < 4000) return

    const p = phaseRef.current
    if (active) {
      if (!p.gpsRecording) {
        remoteCbsRef.current?.onRemoteStartRecording?.()
      } else if (p.gpsPaused) {
        remoteCbsRef.current?.onRemoteResume?.()
      }
    } else if (p.gpsRecording && !p.gpsPaused) {
      remoteCbsRef.current?.onRemotePause?.()
    } else if (p.finishCrossed) {
      remoteCbsRef.current?.onRemoteStopRecording?.()
    }
  }, [noteEncodingTransition])

  const attachEncodingListener = useCallback(() => {
    encodingUnsubRef.current?.()
    ignoreNextEncodingEventRef.current = true
    encodingUnsubRef.current = getActiveCameraBridge().subscribeEncodingActive((active: boolean) => {
      if (ignoreNextEncodingEventRef.current) {
        ignoreNextEncodingEventRef.current = false
        lastEncodingRef.current = active
        setEncoding(active)
        setState((prev) => {
          if (!connectedRef.current) return prev
          if (prev === 'error' || prev === 'scanning' || prev === 'connecting') return prev
          return active ? 'recording' : 'ready'
        })
        return
      }
      handleRemoteEncoding(active)
    })
  }, [handleRemoteEncoding])

  const syncShutter = useCallback(async () => {
    if (!connectedRef.current) return
    if (shutterInFlightRef.current) {
      pendingShutterSyncRef.current = true
      return
    }
    const want = shouldGoProShutterBeActive(phaseRef.current)
    if (want && lastEncodingRef.current) {
      desiredShutterRef.current = true
      return
    }
    if (!want && !lastEncodingRef.current) {
      desiredShutterRef.current = false
      return
    }
    if (want === desiredShutterRef.current) return
    shutterInFlightRef.current = true
    try {
      const bridge = getActiveCameraBridge()
      lastAppShutterAtRef.current = Date.now()
      if (want) {
        awaitingCameraStopRef.current = false
        await bridge.startShutter()
      } else {
        if (desiredShutterRef.current || lastEncodingRef.current) {
          awaitingCameraStopRef.current = true
        }
        await bridge.stopShutter()
      }
      desiredShutterRef.current = want
      noteEncodingTransition(want)
      setEncoding(want)
      setState(want ? 'recording' : 'ready')
    } catch (e) {
      setError(errMessage(e, 'No se pudo sincronizar el obturador'))
      setState('error')
    } finally {
      shutterInFlightRef.current = false
      if (pendingShutterSyncRef.current) {
        pendingShutterSyncRef.current = false
        void syncShutter()
      }
    }
  }, [noteEncodingTransition])

  const beginRideSession = useCallback(() => {
    clipWindowsRef.current = []
    shutterStartedAtRef.current = 0
    shutterEndedAtRef.current = null
    lastEncodingRef.current = false
    awaitingCameraStopRef.current = false
    setClipCount(0)
  }, [])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let cancelled = false
    void (async () => {
      try {
        const s = await getActiveCameraBridge().getSessionStatus?.()
        if (cancelled || !s || (!s.paired && !s.wifiBound)) return
        connectedRef.current = true
        setDevice({
          id: s.deviceId || 'native',
          name: s.wifiSsid || s.deviceName || 'Cámara',
        })
        lastEncodingRef.current = Boolean(s.encoding)
        setEncoding(Boolean(s.encoding))
        setState(s.encoding ? 'recording' : 'ready')
        attachEncodingListener()
        void syncShutter()
      } catch {
        /* plugin viejo */
      }
    })()
    const poll = window.setInterval(() => {
      void (async () => {
        try {
          const s = await getActiveCameraBridge().getSessionStatus?.()
          if (!s) return
          const nativeReady = Boolean(s.paired || s.wifiBound)
          if (!connectedRef.current) {
            if (!nativeReady) return
            connectedRef.current = true
            setDevice({
              id: s.deviceId || 'native',
              name: s.wifiSsid || s.deviceName || 'Cámara',
            })
            lastEncodingRef.current = Boolean(s.encoding)
            setEncoding(Boolean(s.encoding))
            setState(s.encoding ? 'recording' : 'ready')
            attachEncodingListener()
            if (phaseRef.current.gpsRecording) void syncShutter()
            return
          }
          if (Boolean(s.encoding) !== lastEncodingRef.current) {
            handleRemoteEncoding(Boolean(s.encoding))
          } else {
            setEncoding(Boolean(s.encoding))
          }
          if (!nativeReady) {
            connectedRef.current = false
            encodingUnsubRef.current?.()
            encodingUnsubRef.current = null
            setDevice(null)
            setState('idle')
            setEncoding(false)
          }
        } catch {
          /* ignore */
        }
      })()
    }, 4000)
    return () => {
      cancelled = true
      window.clearInterval(poll)
    }
  }, [attachEncodingListener, handleRemoteEncoding, syncShutter])

  useEffect(() => {
    if (Capacitor.isNativePlatform() && connectedRef.current) {
      void syncRidePhaseWithCamera({
        gpsRecording: phase.gpsRecording,
        gpsPaused: phase.gpsPaused,
        startGateCrossed: phase.startGateCrossed,
        hasPublishedGates: phase.hasPublishedGates,
        finishCrossed: phase.finishCrossed,
      }).catch(() => {})
      return
    }
    void syncShutter()
  }, [
    phase.gpsRecording,
    phase.gpsPaused,
    phase.startGateCrossed,
    phase.hasPublishedGates,
    phase.finishCrossed,
    syncShutter,
  ])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    let removeResume: (() => void) | undefined
    void App.addListener('resume', () => {
      if (!connectedRef.current) return
      void syncRidePhaseWithCamera({
        gpsRecording: phaseRef.current.gpsRecording,
        gpsPaused: phaseRef.current.gpsPaused,
        startGateCrossed: phaseRef.current.startGateCrossed,
        hasPublishedGates: phaseRef.current.hasPublishedGates,
      }).catch(() => {})
      void syncShutter()
    }).then((h) => {
      removeResume = () => {
        void h.remove()
      }
    })
    return () => {
      removeResume?.()
    }
  }, [syncShutter])

  const scan = useCallback(async () => {
    setBusy(true)
    setError(null)
    setDevices([])
    setState('scanning')
    try {
      const found: GoProDevice[] = []
      await getActiveCameraBridge().scan((d: GoProDevice) => {
        found.push(d as GoProDevice)
        setDevices((prev) => {
          if (prev.some((x) => x.id === d.id)) return prev
          return [...prev, d as GoProDevice]
        })
      })
      if (found.length === 0) {
        setError('No se encontró ninguna cámara. Enciéndela y activa Bluetooth.')
      }
    } catch (e) {
      setError(errMessage(e, 'No se pudo buscar cámaras'))
      setState(connectedRef.current ? 'ready' : 'error')
    } finally {
      setBusy(false)
      if (connectedRef.current) setState((s) => (s === 'scanning' ? 'ready' : s))
      else setState((s) => (s === 'scanning' ? 'idle' : s))
    }
  }, [])

  const stopScan = useCallback(async () => {
    try {
      await getActiveCameraBridge().stopScan()
    } catch {
      /* noop */
    }
  }, [])

  const connect = useCallback(
    async (deviceId: string, pin?: string) => {
      setBusy(true)
      setError(null)
      setState('connecting')
      try {
        await getActiveCameraBridge().stopScan()
        if (Capacitor.isNativePlatform()) {
          try {
            await requestCameraPermissions()
          } catch {
            /* plugin viejo */
          }
        }
        const next = await getActiveCameraBridge().connect(deviceId, { withWifi: false, pin })
        connectedRef.current = true
        desiredShutterRef.current = false
        setDevice(next)
        setState('ready')
        writePreferredGoProDevice({ id: next.id, name: next.name })
        attachEncodingListener()
        await syncShutter()
        return true
      } catch (e) {
        connectedRef.current = false
        setDevice(null)
        setState('error')
        setError(errMessage(e, 'No se pudo conectar a la cámara'))
        return false
      } finally {
        setBusy(false)
      }
    },
    [attachEncodingListener, syncShutter],
  )

  const reconnectPreferred = useCallback(async () => {
    if (connectedRef.current) return true
    if (busy) return false
    const pref = readPreferredGoProDevice()
    if (!pref?.id) return false
    const ok = await Promise.race([
      connect(pref.id),
      new Promise<boolean>((resolve) => {
        window.setTimeout(() => resolve(false), 22_000)
      }),
    ])
    if (!ok && !connectedRef.current) {
      setState((s) => (s === 'connecting' ? 'idle' : s))
      setBusy(false)
    }
    return ok
  }, [busy, connect])

  const disconnect = useCallback(async () => {
    setBusy(true)
    try {
      encodingUnsubRef.current?.()
      encodingUnsubRef.current = null
      if (desiredShutterRef.current || lastEncodingRef.current) {
        try {
          await getActiveCameraBridge().stopShutter()
        } catch {
          /* noop */
        }
      }
      await getActiveCameraBridge().disconnect()
    } finally {
      connectedRef.current = false
      desiredShutterRef.current = false
      lastEncodingRef.current = false
      setEncoding(false)
      setDevice(null)
      setState('idle')
      setBusy(false)
    }
  }, [])

  const enableMock = useCallback(async () => {
    encodingUnsubRef.current?.()
    encodingUnsubRef.current = null
    connectedRef.current = false
    desiredShutterRef.current = false
    setDevice(null)
    setDevices([])
    setEncoding(false)
    setGoProMockEnabled(true)
    setMockEnabled(true)
    setError(null)
    setState('idle')
    await scan()
  }, [scan])

  const disableMock = useCallback(async () => {
    encodingUnsubRef.current?.()
    encodingUnsubRef.current = null
    connectedRef.current = false
    desiredShutterRef.current = false
    setDevice(null)
    setDevices([])
    setEncoding(false)
    setGoProMockEnabled(false)
    resetGoProBridge()
    setMockEnabled(false)
    setError(null)
    setState('idle')
  }, [])

  const importClips = useCallback(async (
    rideSessionId: string,
    attemptId?: string | null,
    onProgress?: (phase: 'download' | 'save', current: number, total: number) => void,
  ) => {
    if (!connectedRef.current) return []
    setBusy(true)
    const wins = clipWindowsRef.current
    const open = wins.find((w) => w.endedAtMs == null)
    if (open) {
      open.endedAtMs = Date.now()
      shutterEndedAtRef.current = open.endedAtMs
    }
    const starts = wins.map((w) => w.startedAtMs).filter((n) => n > 0)
    const ends = wins.map((w) => w.endedAtMs).filter((n): n is number => n != null && n > 0)
    const since =
      starts.length > 0
        ? Math.min(...starts)
        : shutterStartedAtRef.current || Date.now() - 30 * 60_000
    const until = ends.length > 0 ? Math.max(...ends) : shutterEndedAtRef.current || Date.now()
    try {
      return await importRideVideoFromCamera({
        rideSessionId,
        attemptId,
        sinceEpochMs: since,
        untilEpochMs: until,
        videoGpsOffsetMs: 0,
        onProgress,
      })
    } catch (e) {
      setError(errMessage(e, 'No se pudieron descargar los clips de la cámara'))
      return []
    } finally {
      setBusy(false)
    }
  }, [])

  const getShutterStartedAtMs = useCallback(() => shutterStartedAtRef.current, [])
  const getShutterEndedAtMs = useCallback(() => shutterEndedAtRef.current, [])

  const restoreClipWindows = useCallback(
    (windows: Array<{ startedAtMs: number; endedAtMs: number | null }>, startedAt: number, endedAt: number | null) => {
      clipWindowsRef.current = windows.map((w) => ({ ...w }))
      shutterStartedAtRef.current = startedAt
      shutterEndedAtRef.current = endedAt
      setClipCount(windows.filter((w) => w.endedAtMs != null).length)
    },
    [],
  )

  const getVideoGpsOffsetMs = useCallback(
    (gpsT0EpochMs: number) => computeVideoGpsOffsetMs(shutterStartedAtRef.current, gpsT0EpochMs),
    [],
  )

  const getClipWindows = useCallback(() => clipWindowsRef.current.slice(), [])

  useEffect(() => {
    return () => {
      encodingUnsubRef.current?.()
      void getActiveCameraBridge().stopScan()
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
    clipCount,
    scan,
    stopScan,
    connect,
    reconnectPreferred,
    disconnect,
    enableMock,
    disableMock,
    importClips,
    beginRideSession,
    getShutterStartedAtMs,
    getShutterEndedAtMs,
    getVideoGpsOffsetMs,
    getClipWindows,
    restoreClipWindows,
    isConnected: Boolean(device) && (state === 'ready' || state === 'recording'),
  }
}
