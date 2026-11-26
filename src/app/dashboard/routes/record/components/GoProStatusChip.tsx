'use client'

import { Camera, Loader2, Radio } from 'lucide-react'
import type { GoProConnectionState, GoProDevice } from '@/services/gopro/goproTypes'

const LABELS: Record<GoProConnectionState, string> = {
  idle: 'Cámara',
  scanning: 'Buscando…',
  connecting: 'Conectando…',
  ready: 'Lista',
  recording: 'REC',
  error: 'Error',
}

export function GoProStatusChip({
  state,
  device,
  encoding,
  clipCount,
  onClick,
}: {
  state: GoProConnectionState
  device: GoProDevice | null
  encoding?: boolean
  clipCount?: number
  onClick: () => void
}) {
  const recording = state === 'recording' || Boolean(encoding)
  const ready = state === 'ready' && !recording
  const problem = state === 'error'
  const clips = clipCount && clipCount > 0 ? clipCount : 0

  return (
    <button
      type="button"
      onClick={onClick}
      title={
        device
          ? `${device.name}${clips ? ` · ${clips} clip(s)` : ''}`
          : 'Conectar GoPro'
      }
      aria-label={device ? `GoPro ${LABELS[state]}` : 'Conectar GoPro'}
      className={`inline-flex max-w-[10.5rem] items-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-semibold transition sm:gap-1.5 sm:px-2.5 sm:text-xs ${
        recording
          ? 'border-red-400/40 bg-red-500/15 text-red-300'
          : ready
            ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
            : problem
              ? 'border-amber-400/35 bg-amber-500/10 text-amber-200'
              : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
      }`}
    >
      {state === 'scanning' || state === 'connecting' ? (
        <Loader2 size={14} className="shrink-0 animate-spin" aria-hidden />
      ) : recording ? (
        <Radio size={14} className="shrink-0 animate-pulse" aria-hidden />
      ) : (
        <Camera size={14} className="shrink-0" aria-hidden />
      )}
      <span className="truncate">
        {ready || recording
          ? (device?.name.replace(/^GoPro\s+/i, '') ?? LABELS[state])
          : LABELS[state]}
        {clips > 0 ? ` ·${clips}` : ''}
      </span>
    </button>
  )
}
