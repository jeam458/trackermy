'use client'

import { useEffect, useState } from 'react'
import { Copy, Users, LogOut, Loader2, ScanLine, X } from 'lucide-react'
import type { SquadLobby } from '@/lib/squad/types'
import { SquadQrCode } from './SquadQrCode'
import { SquadQrScannerPanel } from './SquadQrScannerPanel'
import { toast } from '@/lib/toast'

type SquadLobbyModalProps = {
  open: boolean
  onClose: () => void
  overlayZIndex?: number
  lobby: SquadLobby | null
  loading: boolean
  error: string | null
  isInSquad: boolean
  onCreate: () => Promise<void>
  onJoin: (code: string) => Promise<void>
  onScanPayload?: (raw: string) => Promise<void>
  onLeave: () => void
  onKickMember?: (userId: string) => void
  isHost?: boolean
  currentUserId?: string | null
  initialJoinCode?: string | null
  qrValue?: string
  pendingSync?: boolean
  routeLabel?: string | null
  hostLabel?: string | null
  departLabel?: string | null
}

export function SquadLobbyModal({
  open,
  onClose,
  overlayZIndex,
  lobby,
  loading,
  error,
  isInSquad,
  onCreate,
  onJoin,
  onScanPayload,
  onLeave,
  onKickMember,
  isHost = false,
  currentUserId,
  initialJoinCode,
  qrValue,
  pendingSync,
  routeLabel,
  hostLabel,
  departLabel,
}: SquadLobbyModalProps) {
  const [mode, setMode] = useState<'menu' | 'join'>('menu')
  const [joinCode, setJoinCode] = useState('')
  const [scanOpen, setScanOpen] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)

  useEffect(() => {
    if (!open) {
      setScanOpen(false)
      setConfirmLeave(false)
      return
    }
    if (initialJoinCode?.trim()) {
      setMode('join')
      setJoinCode(initialJoinCode.trim().toUpperCase())
    } else if (!isInSquad) {
      setMode('menu')
      setJoinCode('')
    }
  }, [open, initialJoinCode, isInSquad])

  const joinUrl = qrValue || lobby?.session.code || ''

  if (!open) return null

  const copyCode = async () => {
    if (!lobby?.session.code) return
    try {
      await navigator.clipboard.writeText(lobby.session.code)
      toast.success('Código copiado', lobby.session.code)
    } catch {
      toast.warning('No se pudo copiar', 'Copia el código manualmente.')
    }
  }

  const copyLink = async () => {
    if (!joinUrl) return
    try {
      await navigator.clipboard.writeText(joinUrl)
      toast.success('Enlace copiado', 'Compártelo con tu squad.')
    } catch {
      toast.warning('No se pudo copiar', 'Copia el enlace manualmente.')
    }
  }

  const handleScannedCode = (raw: string) => {
    setScanOpen(false)
    if (onScanPayload) {
      void onScanPayload(raw)
      return
    }
    setMode('join')
    setJoinCode(raw)
    void onJoin(raw)
  }

  return (
    <div
      className="fixed inset-0 flex items-start justify-center bg-black/65 p-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-sm"
      style={{ zIndex: overlayZIndex ?? 10050 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="squad-lobby-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#161a20] p-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="squad-lobby-title" className="text-base font-semibold text-white">
              {isInSquad ? 'Squad activo' : 'Bajada en squad'}
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              {isInSquad
                ? 'Comparte el código para que otros se unan antes de grabar.'
                : 'Crea una sala o únete con el código de 6 caracteres.'}
            </p>
          </div>
          <Users size={22} className="shrink-0 text-gdh-brand-highlight" aria-hidden />
        </div>

        {error ? (
          <p className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </p>
        ) : null}

        {isInSquad && lobby ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-gdh-brand/30 bg-gdh-brand/10 p-3 text-center">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Código del squad</p>
              <p className="mt-1 font-mono text-3xl font-bold tracking-[0.35em] text-white">
                {lobby.session.code}
              </p>
              <p className="mt-1 text-xs capitalize text-slate-400">
                Estado: {lobby.session.status}
              </p>
              {lobby.session.expires_at ? (
                <p className="mt-0.5 text-[10px] text-slate-500">
                  Expira: {new Date(lobby.session.expires_at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}
                </p>
              ) : null}
              {routeLabel ? (
                <p className="mt-2 text-sm text-white">{routeLabel}</p>
              ) : null}
              {hostLabel ? (
                <p className="text-xs text-slate-300">Anfitrión: {hostLabel}</p>
              ) : null}
              {departLabel ? (
                <p className="text-xs text-slate-300">Salida: {departLabel}</p>
              ) : null}
              {pendingSync ? (
                <p className="mt-2 text-xs text-amber-200/90">
                  Guardado en este teléfono. Al volver la señal se publica el squad, con los tiempos y los videos de la bajada.
                </p>
              ) : null}
            </div>

            <div className="flex flex-col items-center gap-2">
              <SquadQrCode value={joinUrl || lobby.session.code} />
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void copyCode()}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10"
                >
                  <Copy size={14} aria-hidden />
                  Copiar código
                </button>
                <button
                  type="button"
                  onClick={() => void copyLink()}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10"
                >
                  <Copy size={14} aria-hidden />
                  Copiar enlace
                </button>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                Riders ({lobby.members.length})
              </p>
              <ul className="space-y-2">
                {lobby.members.map((m) => (
                  <li
                    key={m.user_id}
                    className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2"
                  >
                    {m.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={m.avatar_url}
                        alt=""
                        className="h-8 w-8 rounded-full object-cover"
                      />
                    ) : (
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-700 text-xs text-white">
                        {(m.full_name ?? '?').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-white">
                        {m.full_name ?? 'Rider'}
                        {m.role === 'host' ? (
                          <span className="ml-1 text-[10px] text-gdh-brand-highlight">(anfitrión)</span>
                        ) : null}
                      </p>
                    </div>
                    {isHost && m.user_id !== currentUserId && m.role !== 'host' && onKickMember ? (
                      <button
                        type="button"
                        onClick={() => onKickMember(m.user_id)}
                        className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-500/10 hover:text-red-400 transition-colors"
                        aria-label={`Expulsar a ${m.full_name ?? 'Rider'}`}
                      >
                        <X size={14} aria-hidden />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>

            {confirmLeave ? (
              <div className="space-y-2">
                <p className="text-xs text-amber-200/90 text-center">
                  ¿Salir del squad? Perderás la sincronización en tiempo real.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(false)}
                    className="flex-1 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-300 hover:bg-white/10"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmLeave(false)
                      onLeave()
                    }}
                    className="flex-1 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300 hover:bg-red-500/20"
                  >
                    Salir
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmLeave(true)}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-300 hover:bg-white/10"
              >
                <LogOut size={16} aria-hidden />
                Salir del squad
              </button>
            )}
          </div>
        ) : mode === 'join' ? (
          <div className="mt-4 space-y-3">
            <label className="block text-xs text-slate-400" htmlFor="squad-join-code">
              Código de 6 caracteres
            </label>
            <input
              id="squad-join-code"
              value={joinCode}
              onChange={(e) =>
                setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 6))
              }
              placeholder="ABC234"
              className="w-full rounded-xl border border-white/15 bg-black/30 px-3 py-3 text-center font-mono text-xl tracking-[0.3em] text-white outline-none focus:border-gdh-brand/50"
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="button"
              disabled={loading || joinCode.length !== 6}
              onClick={() => void onJoin(joinCode)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-gdh-brand/35 bg-gdh-brand/15 px-3 py-3 text-sm font-semibold text-white hover:bg-gdh-brand/20 disabled:opacity-50"
            >
              {loading ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
              Unirme al squad
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => setScanOpen(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3 py-3 text-sm font-semibold text-cyan-100 hover:bg-cyan-500/15 disabled:opacity-50"
            >
              <ScanLine size={16} aria-hidden />
              Escanear QR
            </button>
            <button
              type="button"
              onClick={() => setMode('menu')}
              className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-300 hover:bg-white/10"
            >
              Volver
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => void onCreate()}
              className="flex w-full items-center justify-between rounded-xl border border-gdh-brand/35 bg-gdh-brand/10 px-3 py-3 text-left hover:bg-gdh-brand/15 disabled:opacity-50"
            >
              <span>
                <span className="block text-sm font-semibold text-white">Crear squad</span>
                <span className="block text-xs text-slate-300">Genera un código para tu grupo.</span>
              </span>
              {loading ? <Loader2 size={18} className="animate-spin text-gdh-brand-highlight" /> : null}
            </button>
            <button
              type="button"
              onClick={() => setMode('join')}
              className="flex w-full items-center justify-between rounded-xl border border-white/15 bg-white/5 px-3 py-3 text-left hover:bg-white/10"
            >
              <span>
                <span className="block text-sm font-semibold text-slate-100">Unirme con código</span>
                <span className="block text-xs text-slate-400">Introduce el código del anfitrión.</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => setScanOpen(true)}
              className="flex w-full items-center justify-between rounded-xl border border-cyan-400/25 bg-cyan-500/10 px-3 py-3 text-left hover:bg-cyan-500/15"
            >
              <span>
                <span className="block text-sm font-semibold text-cyan-100">Escanear QR</span>
                <span className="block text-xs text-slate-400">Usa la cámara para unirte al squad.</span>
              </span>
              <ScanLine size={18} className="shrink-0 text-cyan-300" aria-hidden />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="mt-3 w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-300 hover:bg-white/10"
        >
          Cerrar
        </button>
      </div>

      <SquadQrScannerPanel
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onCode={handleScannedCode}
        overlayZIndex={overlayZIndex}
      />
    </div>
  )
}
