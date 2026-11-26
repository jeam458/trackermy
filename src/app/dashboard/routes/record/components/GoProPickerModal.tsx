'use client'

import { Camera, Loader2, Unplug } from 'lucide-react'
import Link from 'next/link'
import type { GoProConnectionState, GoProDevice } from '@/services/gopro/goproTypes'
import { BrandSpinner } from '@/components/ui/BrandLogoLoader'

type Props = {
  open: boolean
  overlayZIndex?: number
  state: GoProConnectionState
  devices: GoProDevice[]
  device: GoProDevice | null
  error: string | null
  busy: boolean
  mockEnabled: boolean
  encoding: boolean
  onClose: () => void
  onScan: () => void
  onConnect: (deviceId: string) => void
  onDisconnect: () => void
  onEnableMock: () => void
  onDisableMock: () => void
  onContinueWithoutCamera: () => void
}

export function GoProPickerModal({
  open,
  overlayZIndex,
  state,
  devices,
  device,
  error,
  busy,
  mockEnabled,
  encoding,
  onClose,
  onScan,
  onConnect,
  onDisconnect,
  onEnableMock,
  onDisableMock,
  onContinueWithoutCamera,
}: Props) {
  if (!open) return null

  const connected = Boolean(device) && (state === 'ready' || state === 'recording' || state === 'connecting')

  return (
    <div
      className="fixed inset-0 flex items-start justify-center bg-black/65 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-sm"
      style={{ zIndex: overlayZIndex ?? 10050 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="gopro-picker-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#161a20] p-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="gopro-picker-title" className="text-base font-semibold text-white">
              Cámara
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Conéctala antes de Iniciar (GoPro / Session 4 / Insta360). REC/STOP en la cámara pausa o reanuda BLU3.
              Puedes generar varios clips en la misma bajada; al terminar se descargan.
            </p>
          </div>
          <Camera size={22} className="shrink-0 text-gdh-brand-highlight" aria-hidden />
        </div>

        {error ? (
          <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {error}
          </p>
        ) : null}

        {connected && device ? (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-3">
              <p className="text-[11px] uppercase tracking-wide text-slate-400">Cámara lista</p>
              <p className="mt-1 text-sm font-semibold text-white">{device.name}</p>
              <p className="mt-1 text-xs text-slate-400">
                {encoding
                  ? 'Grabando vídeo · STOP en cámara = pausa en BLU3'
                  : 'Lista · REC en cámara puede arrancar o reanudar el GPS'}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void onDisconnect()}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-300 hover:bg-white/10 disabled:opacity-50"
            >
              <Unplug size={16} aria-hidden />
              Desconectar
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onScan()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-gdh-brand/35 bg-gdh-brand/15 px-3 py-3 text-sm font-semibold text-white hover:bg-gdh-brand/20 disabled:opacity-50"
            >
              {state === 'scanning' ? (
                <Loader2 size={16} className="animate-spin" aria-hidden />
              ) : (
                <Camera size={16} aria-hidden />
              )}
              {state === 'scanning' ? 'Buscando cámaras…' : 'Buscar cámara'}
            </button>

            {busy && state === 'connecting' ? (
              <div className="flex items-center justify-center gap-2 py-2 text-xs text-slate-400">
                <BrandSpinner size={18} /> Conectando…
              </div>
            ) : null}

            {devices.length > 0 ? (
              <ul className="space-y-2">
                {devices.map((d) => (
                  <li key={d.id}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onConnect(d.id)}
                      className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-left hover:bg-white/10 disabled:opacity-50"
                    >
                      <span>
                        <span className="block text-sm font-semibold text-white">{d.name}</span>
                        <span className="mt-0.5 block font-mono text-[10px] text-slate-500">{d.id}</span>
                        {d.rssi != null ? (
                          <span className="block text-[11px] text-slate-500">Señal {d.rssi} dBm</span>
                        ) : null}
                      </span>
                      <span className="text-xs font-medium text-gdh-brand-highlight">Conectar</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-center text-xs text-slate-500">
                GoPro (HERO4 Session / HERO9+) o Insta360, encendida y con Bluetooth / Wi‑Fi activo.
              </p>
            )}

            {mockEnabled ? (
              <button
                type="button"
                onClick={() => void onDisableMock()}
                className="w-full text-center text-[11px] text-slate-500 underline-offset-2 hover:text-slate-300 hover:underline"
              >
                Desactivar simulación
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void onEnableMock()}
                className="w-full rounded-xl border border-cyan-400/25 bg-cyan-500/10 px-3 py-2.5 text-left hover:bg-cyan-500/15 disabled:opacity-50"
              >
                <span className="block text-sm font-semibold text-cyan-100">Probar sin cámara</span>
                <span className="block text-xs text-slate-400">
                  Simula una GoPro en el navegador (mock).
                </span>
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onContinueWithoutCamera}
          className="mt-3 w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-300 hover:bg-white/10"
        >
          Continuar sin cámara
        </button>
        <div className="mt-2 flex flex-col gap-1.5 text-center text-[11px]">
          <Link
            href="/dashboard/gopro"
            className="font-semibold text-gdh-brand-highlight underline-offset-2 hover:underline"
          >
            Laboratorio GoPro (probar comandos)
          </Link>
          <Link
            href="/dashboard/gallery/rides"
            className="text-slate-500 underline-offset-2 hover:text-slate-300 hover:underline"
          >
            Galería de bajadas
          </Link>
        </div>
      </div>
    </div>
  )
}
