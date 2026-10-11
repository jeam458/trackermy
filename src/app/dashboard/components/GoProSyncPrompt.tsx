'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Camera, Loader2, X } from 'lucide-react'
import { useGoProSession } from '@/hooks/useGoProSession'
import { readPreferredGoProDevice } from '@/services/gopro/goproPreferredDevice'
import type { GoProRidePhase } from '@/services/gopro/goproTypes'

const DISMISS_KEY = 'patt:gopro-sync-prompt-dismissed'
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

/** Modal al abrir Descubrir: conecta la GoPro aquí. Si ya hay una guardada, se enlaza sola. */
export function GoProSyncPrompt() {
  const gopro = useGoProSession(HOME_PHASE)
  const [open, setOpen] = useState(false)
  const autoStarted = useRef(false)
  const reconnectRef = useRef(gopro.reconnectPreferred)
  const connectedRef = useRef(gopro.isConnected)
  reconnectRef.current = gopro.reconnectPreferred
  connectedRef.current = gopro.isConnected

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (connectedRef.current) {
        if (!sessionFlag(DISMISS_KEY)) setOpen(true)
        return
      }
      const preferred = readPreferredGoProDevice()
      if (preferred && !autoStarted.current) {
        autoStarted.current = true
        void reconnectRef.current()
      }
      if (!sessionFlag(DISMISS_KEY)) setOpen(true)
    }, 800)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!open || !gopro.isConnected) return
    const timer = window.setTimeout(() => {
      setSessionFlag(DISMISS_KEY)
      setOpen(false)
    }, 1600)
    return () => window.clearTimeout(timer)
  }, [open, gopro.isConnected])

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
                  ? 'GoPro lista'
                  : connecting
                    ? 'Conectando tu GoPro'
                    : 'Conecta tu GoPro'}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {gopro.isConnected
                  ? `${cameraLabel ?? 'La cámara'} quedó enlazada. La próxima vez que abras BLU3 se conecta sola.`
                  : preferred
                    ? `Enciende ${preferred.name} y déjala cerca. Si ya la enlazaste, BLU3 la busca al abrir la app.`
                    : 'Enciéndela, con Bluetooth, y búscala aquí. Cuando la enlaces, la próxima vez se conecta sola al abrir BLU3.'}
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
            {preferred && !gopro.devices.length ? (
              <button
                type="button"
                disabled={gopro.busy}
                onClick={() => void gopro.reconnectPreferred()}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-gdh-brand/35 bg-gdh-brand/15 px-3 py-3 text-sm font-semibold text-white hover:bg-gdh-brand/20 disabled:opacity-50"
              >
                {gopro.state === 'connecting' ? (
                  <Loader2 size={16} className="animate-spin" aria-hidden />
                ) : (
                  <Camera size={16} aria-hidden />
                )}
                {gopro.state === 'connecting' ? `Conectando ${preferred.name}…` : `Conectar ${preferred.name}`}
              </button>
            ) : null}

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
              {gopro.state === 'scanning' ? 'Buscando cámaras…' : 'Buscar GoPro'}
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
                      <span className="text-sm font-semibold text-white">{device.name}</span>
                      <span className="text-xs font-medium text-gdh-brand-highlight">Conectar</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-center text-xs text-slate-500">
                HERO9 o posterior, encendida y con Bluetooth activo.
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
          className="mt-2 block text-center text-[11px] font-semibold text-gdh-brand-highlight underline-offset-2 hover:underline"
        >
          Abrir ajustes de la cámara
        </Link>
      </div>
    </div>
  )
}
