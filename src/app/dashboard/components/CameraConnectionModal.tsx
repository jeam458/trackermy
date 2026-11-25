'use client'

import { useCallback, useEffect, useState } from 'react'
import { Plus, RefreshCw, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useGoProSession } from '@/hooks/useGoProSession'
import type { GoProRidePhase } from '@/services/gopro/goproTypes'
import { getCameraType, setCameraType, type CameraType } from '@/services/camera/cameraManager'

/**
 * Modal para escanear y conectar cámaras (GoPro o Insta360).
 * Reutiliza useGoProSession que ya tiene toda la lógica de scan/connect/disconnect.
 */
export function CameraConnectionModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const [cameraType, setCameraTypeState] = useState<CameraType>(getCameraType())
  const [showCameraType, setShowCameraType] = useState(false)

  // Fase vacía: no estamos grabando, solo queremos conectar la cámara
  const emptyPhase: GoProRidePhase = {
    gpsRecording: false,
    gpsPaused: false,
    startGateCrossed: false,
    hasPublishedGates: false,
    finishCrossed: false,
  }

  const {
    state,
    device,
    devices,
    error,
    busy,
    scan,
    stopScan,
    connect,
    disconnect,
    isConnected,
  } = useGoProSession(emptyPhase)

  useEffect(() => {
    setCameraTypeState(getCameraType())
  }, [])

  const handleScan = async () => {
    await scan()
  }

  const handleConnect = async (id: string) => {
    await connect(id)
    onClose()
  }

  const handleDisconnect = async () => {
    await disconnect()
  }

  const handleChangeType = (next: CameraType) => {
    setCameraType(next)
    setCameraTypeState(next)
  }

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[2147483647] flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="relative z-[1000000] w-full max-w-lg rounded-2xl border border-white/15 bg-[#12161c] p-5 shadow-2xl backdrop-blur-md flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-white">Conectar cámara</h3>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white transition-colors"
          >
            <X size={18} strokeWidth={2} />
          </button>
        </div>

        {/* Selector de tipo de cámara */}
        <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-2 py-1.5">
          <label className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold shrink-0">
            Tipo
          </label>
          <button
            onClick={() => handleChangeType('gopro')}
            disabled={cameraType === 'gopro'}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors disabled:opacity-100 ${
              cameraType === 'gopro'
                ? 'bg-white/20 text-white shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }"
          >
            <Plus size={11} className="shrink-0" />
            <span>GoPro</span>
          </button>
          <button
            onClick={() => handleChangeType('insta360')}
            disabled={cameraType === 'insta360'}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors disabled:opacity-100 ${
              cameraType === 'insta360'
                ? 'bg-white/20 text-white shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }"
          >
            <Plus size={11} className="shrink-0" />
            <span>Insta360</span>
          </button>
        </div>

        {/* Estado actual */}
        <div className="flex items-center justify-between px-1">
          <span className="text-xs text-slate-400">Estado</span>
          <span
            className={`text-xs font-medium px-2 py-0.5 rounded-full ${
              isConnected
                ? 'bg-green-500/10 text-green-400 border border-green-500/20'
                : 'bg-slate-700/30 text-slate-400 border border-slate-700/20'
            }`}
          >
            {isConnected ? 'Conectado' : 'Desconectado'}
          </span>
        </div>

        {device && isConnected && (
          <div className="px-1">
            <p className="text-sm text-white">{device.name}</p>
            <p className="text-xs text-slate-400">{device.id}</p>
            <button
              onClick={handleDisconnect}
              className="mt-2 w-full py-2 rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 text-xs font-medium hover:bg-red-500/20 transition-colors"
            >
              Desconectar
            </button>
          </div>
        )}

        {!isConnected && (
          <div className="flex-1">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-slate-400">Dispositivos cercanos</span>
              <button
                onClick={handleScan}
                disabled={busy}
                className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors disabled:opacity-50 ${
                  busy ? 'bg-white/5' : 'bg-white/5 hover:bg-white/10'
                }"
              >
                <RefreshCw size={12} strokeWidth={2} />
                <span className="hidden sm:inline">Escanear</span>
              </button>
            </div>

            {busy && (
              <div className="flex items-center gap-2 py-2">
                <span className="text-xs text-slate-400">Buscando…</span>
              </div>
            )}

            <div className="space-y-1 max-h-48 overflow-y-auto">
              {devices.length === 0 && !busy && (
                <p className="text-xs text-slate-500 text-center py-4">
                  No se encontraron cámaras. Enciende la cámara y activa Bluetooth/Wi‑Fi.
                </p>
              )}
              {devices.map((d) => (
                <button
                  key={d.id}
                  onClick={() => handleConnect(d.id)}
                  disabled={busy}
                  className="flex items-center justify-between w-full px-3 py-2.5 rounded-lg border border-white/10 bg-[#0d1114] hover:bg-white/5 transition-colors disabled:opacity-50"
                >
                  <div className="flex items-center gap-2">
                    <Plus size={14} className="shrink-0" />
                    <div>
                      <p className="text-sm text-white">{d.name}</p>
                      <p className="text-xs text-slate-400">{d.id}</p>
                    </div>
                  </div>
                  <span className="text-xs text-slate-400">{d.rssi != null ? d.rssi + ' dBm' : '—'}</span>
                </button>
              ))}
            </div>

            {error && (
              <p className="mt-2 text-xs text-red-400 text-center">{error}</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
