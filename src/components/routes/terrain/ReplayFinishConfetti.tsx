'use client'

import { useMemo } from 'react'

const COLORS = ['#d98544', '#507da0', '#fbbf24', '#faf8f5', '#94a3b8', '#f472b6']

type Piece = {
  id: number
  side: 'left' | 'right'
  topPct: number
  delayMs: number
  color: string
  w: number
  h: number
  rot: number
}

function buildPieces(n: number): Piece[] {
  return Array.from({ length: n }, (_, id) => ({
    id,
    side: id % 2 === 0 ? 'left' : 'right',
    topPct: 8 + (id % 7) * 11,
    delayMs: (id % 6) * 90,
    color: COLORS[id % COLORS.length]!,
    w: 5 + (id % 3) * 2,
    h: 3 + (id % 4),
    rot: (id % 5) * 36,
  }))
}

type Props = {
  active: boolean
}

/** Confeti lateral al cruzar la meta (pica-pica). */
export function ReplayFinishConfetti({ active }: Props) {
  const pieces = useMemo(() => buildPieces(28), [])

  if (!active) return null

  return (
    <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden" aria-hidden>
      {pieces.map((p) => (
        <span
          key={p.id}
          className="absolute block rounded-sm opacity-90 animate-[replay-confetti-burst_1.8s_ease-out_forwards]"
          style={{
            top: `${p.topPct}%`,
            left: p.side === 'left' ? '2%' : undefined,
            right: p.side === 'right' ? '2%' : undefined,
            width: p.w,
            height: p.h,
            background: p.color,
            transform: `rotate(${p.rot}deg)`,
            animationDelay: `${p.delayMs}ms`,
            ['--confetti-dx' as string]: p.side === 'left' ? '42vw' : '-42vw',
          }}
        />
      ))}
    </div>
  )
}
