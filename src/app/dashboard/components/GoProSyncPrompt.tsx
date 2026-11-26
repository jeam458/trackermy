'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Camera, Loader2, X } from 'lucide-react'
import { useGoProSession } from '@/hooks/useGoProSession'
import { readPreferredGoProDevice } from '@/services/gopro/goproPreferredDevice'
import type { GoProRidePhase } from '@/services/gopro/goproTypes'

const DISMISS_KEY = 'patt:gopro-sync-prompt-dismissed'
export const OPEN_CAMERA_MODAL_EVENT = 'patt:open-camera-modal'

const HOME_PHASE: GoProRidePhase = {
  gpsRecording: false,
  gpsPaused: false,
  startGateCrossed: false,
  hasPublishedGates: false,
}

function sessionFlag(key: string): boolean {
  try {
    return sessionStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function setSessionFlag(key: string) {
  try {
    sessionStorage.setItem(key, '1')
  } catch {
    /* sesión no disponible */
  }
}

export function openCameraConnectModal() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_CAMERA_MODAL_EVENT))
  }
}

/** Modal único para conectar cámara (al abrir Descubrir o al pulsar "Cámara" en el sidebar lateral izquierdo). */
export function GoProSyncPrompt() {
  const pathname = usePathname() || ''
  const gopro = useGoProSession(HOME_PHASE)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onOpenModal = () => setOpen(true)
    window.addEventListener(OPEN_CAMERA_MODAL_EVENT, onOpenModal)
    return () => window.removeEventListener(OPEN_CAMERA_MODAL_EVENT, onOpenModal)
  }, [])

  useEffect(() => {
    if (pathname !== '/dashboard') return
    const timer = window.setTimeout(() => {
      // No reconectar automáticamente: el usuario abre el modal y pulsa Buscar cámara.
      if (!sessionFlag(DISMISS_KEY)) setOpen(true)
    }, 800)
    return () => window.clearTimeout(timer)
  }, [pathname])

  if (!open) return null

  const preferred = readPreferredGoProDevice()
  const connecting = gopro.busy && (gopro.state === 'connecting' || gopro.state === 'scanning')
  const cameraLabel = gopro.device?.name || preferred?.name || null

  const dismiss = () => {
    setSessionFlag(DISMISS_KEY)
    setOpen(false)
  }

  return (
    <div
      className="fixed inset-0 z-[10040] flex items-start justify-center bg-black/65 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gopro-home-title"
    >
      <div className="w-full max-w-md rounded-[1.5rem] border border-gdh-brand/25 bg-gdh-card p-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gdh-brand/15 text-gdh-brand-highlight">
              <Camera size={18} aria-hidden />
            </span>
            <div>
              <h2 id="gopro-home-title" className="text-base font-semibold text-white">
                {gopro.isConnected
                  ? 'Cámara lista'
                  : connecting
                    ? 'Conectando tu cámara'
                    : 'Conecta tu cámara'}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {gopro.isConnected
                  ? `${cameraLabel ?? 'La cámara'} quedó enlazada. La próxima vez que abras BLU3 se conecta sola.`
                  : 'Enciende la cámara y actívala en modo App / emparejamiento. Pulsa Buscar cámara para verla en la lista.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-white/10 hover:text-white"
            aria-label="Ahora no"
          >
            <X size={16} />
          </button>
        </div>

        {gopro.error ? (
          <p className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
            {gopro.error}
          </p>
        ) : null}

        {gopro.isConnected && cameraLabel ? (
          <p className="mt-4 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-3 text-sm font-semibold text-white">
            {cameraLabel}
          </p>
        ) : (
          <div className="mt-4 space-y-3">
            <button
              type="button"
              disabled={gopro.busy}
              onClick={() => void gopro.scan()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-sm font-semibold text-slate-100 hover:bg-white/10 disabled:opacity-50"
            >
              {gopro.state === 'scanning' ? (
                <Loader2 size={16} className="animate-spin" aria-hidden />
              ) : (
                <Camera size={16} aria-hidden />
              )}
              {gopro.state === 'scanning' ? 'Buscando cámaras…' : 'Buscar cámara'}
            </button>

            {gopro.devices.length > 0 ? (
              <ul className="space-y-2">
                {gopro.devices.map((device) => (
                  <li key={device.id}>
                    <button
                      type="button"
                      disabled={gopro.busy}
                      onClick={() => void gopro.connect(device.id)}
                      className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-left hover:bg-white/10 disabled:opacity-50"
                    >
                      <span className="block text-sm font-semibold text-white">{device.name}</span>
                      <span className="mt-0.5 block font-mono text-[10px] text-slate-500">{device.id}</span>
                      <span className="text-xs font-medium text-gdh-brand-highlight">Conectar</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-center text-xs text-slate-500">
                GoPro (HERO4 Session / HERO9+) o Insta360, con Bluetooth o Wi‑Fi activo.
              </p>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={dismiss}
          className="mt-3 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-slate-300 hover:bg-white/10"
        >
          {gopro.isConnected ? 'Seguir' : 'Ahora no'}
        </button>
        <Link
          href="/dashboard/gopro"
          onClick={dismiss}
          className="mt-2 block text-center text-[11px] font-semibold text-gdh-brand-highlight underline-offset-2 hover:underline"
        >
          Abrir ajustes de la cámara
        </Link>
      </div>
    </div>
  )
}
