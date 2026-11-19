'use client'

import { useEffect, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { playSquadBeep } from '@/lib/squadPauseSignal'

type Props = {
  /** Estado del squad: 'paused' | 'recording' | null (sin squad). */
  squadStatus: string | null
  /** Si el rider está en un squad. */
  isInSquad: boolean
  /** Si el rider es el host. */
  isHost: boolean
}

/**
 * Indicador visual grande de pausa/reanudación del squad.
 * Se muestra cuando el squad está pausado (online o detectado por proximidad).
 * Emite un beep cuando cambia el estado.
 */
export function SquadPauseIndicator({ squadStatus, isInSquad, isHost }: Props) {
  const [showResume, setShowResume] = useState(false)
  const [visible, setVisible] = useState(false)
  const prevStatusRef = useState<string | null>(null)

  useEffect(() => {
    if (!isInSquad) {
      setVisible(false)
      return
    }

    const prev = prevStatusRef[0]
    if (squadStatus === 'paused' && prev !== 'paused') {
      setVisible(true)
      setShowResume(false)
      playSquadBeep('pause')
    } else if (squadStatus === 'recording' && prev === 'paused') {
      setVisible(true)
      setShowResume(true)
      playSquadBeep('resume')
      // Ocultar después de 3s.
      const t = setTimeout(() => setVisible(false), 3000)
      return () => clearTimeout(t)
    } else if (squadStatus === 'recording' && prev !== 'paused') {
      setVisible(false)
    }
    prevStatusRef[1](squadStatus)
  }, [squadStatus, isInSquad])

  if (!isInSquad || !visible) return null

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[1095] flex items-center justify-center"
      aria-live="assertive"
      role="status"
    >
      <div
        className={`flex flex-col items-center gap-3 rounded-3xl px-8 py-6 shadow-2xl backdrop-blur-md ${
          showResume
            ? 'bg-emerald-500/20 border border-emerald-500/40'
            : 'bg-amber-500/20 border border-amber-500/40'
        }`}
      >
        {showResume ? (
          <Play size={48} className="text-emerald-400" aria-hidden />
        ) : (
          <Pause size={48} className="text-amber-400" aria-hidden />
        )}
        <p className="text-2xl font-bold text-white">
          {showResume ? 'Reanudando' : 'Pausado'}
        </p>
        <p className="text-sm text-slate-300">
          {isHost
            ? showResume
              ? 'El squad reanuda la bajada'
              : 'El squad está en pausa'
            : showResume
              ? 'El anfitrión reanudó la bajada'
              : 'El anfitrión pausó la bajada'}
        </p>
      </div>
    </div>
  )
}