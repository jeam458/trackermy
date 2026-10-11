'use client'

import { MAP_AVATAR_THUMB_IMG_CLASS } from '@/components/routes/mapTheme'
import { cn } from '@/lib/utils'

export type CyclistViewAngle = 'rear' | 'front'

export type ReplayCyclistMarkerProps = {
  playing: boolean
  viewAngle: CyclistViewAngle
  gradePct?: number | null
  avatarUrl?: string | null
  displayName?: string | null
  className?: string
}

const BALLOON_PX = 22

function normalizeReplayAvatarUrl(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null
  let s = raw.trim()
  if (s.startsWith('//')) s = `https:${s}`
  if (s.startsWith('/') && typeof window !== 'undefined' && window.location?.origin) {
    s = `${window.location.origin}${s}`
  }
  try {
    const u = new URL(s)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    return u.href
  } catch {
    return null
  }
}

export function gradeToPitchDeg(gradePct: number | null | undefined): number {
  if (gradePct == null || !Number.isFinite(gradePct) || gradePct === 0) return 0
  const pitch = -Math.max(-12, Math.min(12, gradePct * 0.55))
  return Object.is(pitch, -0) ? 0 : pitch
}

function RiderBalloonHead({
  avatar,
  initial,
}: {
  avatar: string | null
  initial: string
}) {
  return (
    <div className="relative z-20 flex flex-col items-center">
      <div
        className="relative flex items-center justify-center overflow-hidden rounded-full border-2 border-gdh-brand bg-slate-950 shadow-[0_2px_10px_rgba(0,0,0,0.75)]"
        style={{ width: BALLOON_PX, height: BALLOON_PX }}
      >
        {avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={avatar}
            alt=""
            className={cn('h-full w-full object-cover', MAP_AVATAR_THUMB_IMG_CLASS)}
          />
        ) : (
          <span className="text-[9px] font-bold text-gdh-brand-highlight">{initial}</span>
        )}
      </div>
      <div
        className="h-0 w-0 border-x-[4px] border-t-[5px] border-x-transparent border-t-gdh-brand -mt-px"
        aria-hidden
      />
    </div>
  )
}

/** Vista trasera compacta: rueda, torso, manillar, piernas pedaleando. */
function CyclistRearCompact({
  playing,
  leanDeg,
  avatar,
  initial,
}: {
  playing: boolean
  leanDeg: number
  avatar: string | null
  initial: string
}) {
  return (
    <div
      className={cn('relative mx-auto', playing && 'animate-[replay-cyclist-bob-3d_0.36s_ease-in-out_infinite]')}
      style={{
        width: 44,
        height: 56,
        transform: `rotateX(${leanDeg}deg)`,
        transformStyle: 'preserve-3d',
      }}
    >
      <div className="absolute left-1/2 top-0 z-20 -translate-x-1/2">
        <RiderBalloonHead avatar={avatar} initial={initial} />
      </div>

      <svg
        viewBox="0 0 44 50"
        className="absolute bottom-0 left-0 h-[46px] w-full drop-shadow-[0_4px_12px_rgba(0,0,0,0.75)]"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden
      >
        <ellipse cx="22" cy="46" rx="12" ry="2.5" fill="rgba(0,0,0,0.5)" />
        {/* Rueda trasera (dominante, vista desde atrás) */}
        <circle
          cx="22"
          cy="40"
          r="9.5"
          fill="#1c1410"
          stroke="#d98544"
          strokeWidth="2.2"
          className={cn(playing && 'origin-[22px_40px] animate-[replay-cyclist-wheel_0.22s_linear_infinite]')}
        />
        <circle cx="22" cy="40" r="2" fill="#4a3728" />
        {/* Rueda delantera (más pequeña, más arriba) */}
        <ellipse
          cx="22"
          cy="30"
          rx="5.5"
          ry="2.2"
          fill="#1c1410"
          stroke="#c9784f"
          strokeWidth="1.6"
          className={cn(playing && 'origin-[22px_30px] animate-[replay-cyclist-wheel_0.22s_linear_infinite]')}
        />
        {/* Cuadro + sillín */}
        <path d="M14 34 L30 34 L28 28 L16 28 Z" fill="#2a2018" stroke="#c9784f" strokeWidth="1.4" />
        {/* Torso / espalda */}
        <path
          d="M16 28 Q22 20 28 28"
          fill="#3d2e24"
          stroke="#d98544"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        {/* Manillar */}
        <path d="M8 26 L36 26" stroke="#b8c4d4" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M8 26 L8 24 M36 26 L36 24" stroke="#94a3b8" strokeWidth="1.5" strokeLinecap="round" />
        {/* Brazos al manillar */}
        <path d="M16 24 L8 26" stroke="#c9784f" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M28 24 L36 26" stroke="#c9784f" strokeWidth="1.8" strokeLinecap="round" />
        {/* Bielas */}
        <g
          className={cn(
            playing && 'origin-[22px_34px] animate-[replay-cyclist-crank_0.22s_linear_infinite]'
          )}
        >
          <circle cx="22" cy="34" r="2" fill="#507da0" />
          <path d="M22 34 L18 38" stroke="#fbbf24" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M22 34 L26 38" stroke="#fbbf24" strokeWidth="1.8" strokeLinecap="round" />
        </g>
        {/* Piernas (pedaleo alterno) */}
        <path
          d="M20 34 L17 40"
          stroke="#d98544"
          strokeWidth="2"
          strokeLinecap="round"
          className={cn(playing && 'animate-[replay-cyclist-leg-l_0.22s_ease-in-out_infinite]')}
        />
        <path
          d="M24 34 L27 40"
          stroke="#d98544"
          strokeWidth="2"
          strokeLinecap="round"
          className={cn(playing && 'animate-[replay-cyclist-leg-r_0.22s_ease-in-out_infinite]')}
        />
      </svg>
    </div>
  )
}

function CyclistFrontCompact({
  playing,
  avatar,
  initial,
}: {
  playing: boolean
  avatar: string | null
  initial: string
}) {
  return (
    <div
      className={cn('relative mx-auto', playing && 'animate-[replay-cyclist-bob-3d_0.4s_ease-in-out_infinite]')}
      style={{ width: 44, height: 56 }}
    >
      <div className="absolute left-1/2 top-0 z-20 -translate-x-1/2">
        <RiderBalloonHead avatar={avatar} initial={initial} />
      </div>
      <svg
        viewBox="0 0 44 50"
        className="absolute bottom-0 left-0 h-[46px] w-full drop-shadow-[0_4px_12px_rgba(0,0,0,0.75)]"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden
      >
        <ellipse cx="22" cy="46" rx="12" ry="2.5" fill="rgba(0,0,0,0.5)" />
        <circle
          cx="22"
          cy="40"
          r="9.5"
          fill="#1c1410"
          stroke="#d98544"
          strokeWidth="2.2"
          className={cn(playing && 'origin-[22px_40px] animate-[replay-cyclist-wheel_0.22s_linear_infinite]')}
        />
        <path d="M8 28 L36 28" stroke="#b8c4d4" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M14 28 L12 36 M30 28 L32 36" stroke="#c9784f" strokeWidth="1.8" strokeLinecap="round" />
        <path
          d="M16 22 Q22 30 28 22 L26 16 Q22 20 18 16 Z"
          fill="#3d2e24"
          stroke="#d98544"
          strokeWidth="1.5"
        />
      </svg>
    </div>
  )
}

export function ReplayCyclistMarker({
  playing,
  viewAngle,
  gradePct,
  avatarUrl,
  displayName,
  className,
}: ReplayCyclistMarkerProps) {
  const leanDeg = gradeToPitchDeg(gradePct)
  const avatar = normalizeReplayAvatarUrl(avatarUrl)
  const initial =
    displayName?.trim()?.charAt(0)?.toUpperCase() ||
    displayName?.trim()?.split(/\s+/)[0]?.charAt(0)?.toUpperCase() ||
    '?'

  return (
    <div
      className={cn('replay-cyclist-3d pointer-events-none flex justify-center', className)}
      style={{ width: 44, height: 58, perspective: '180px' }}
      aria-hidden
    >
      {viewAngle === 'front' ? (
        <CyclistFrontCompact playing={playing} avatar={avatar} initial={initial} />
      ) : (
        <CyclistRearCompact playing={playing} leanDeg={leanDeg} avatar={avatar} initial={initial} />
      )}
    </div>
  )
}
