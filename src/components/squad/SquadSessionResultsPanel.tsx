'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Trophy, Users } from 'lucide-react'
import { fetchSquadSessionResults } from '@/lib/squad/squadSessionService'
import type { SquadSessionResultRow } from '@/lib/squad/types'
import { BrandSpinner } from '@/components/ui/BrandLogoLoader'
import { Skeleton } from '@/components/ui/Skeleton'
import { cn } from '@/lib/utils'
import { formatRideDuration } from '@/lib/formatRideDuration'

function formatTimeShort(totalSec: number | null | undefined) {
  if (totalSec == null || !Number.isFinite(totalSec)) return '—'
  return formatRideDuration(totalSec)
}

function speedKmh(speedMps: number | null | undefined) {
  if (speedMps == null || !Number.isFinite(speedMps)) return '—'
  return `${Math.round(speedMps * 3.6)} km/h`
}

type Props = {
  sessionId: string
  currentUserId: string
  currentAttemptId?: string | null
}

export function SquadSessionResultsPanel({ sessionId, currentUserId, currentAttemptId }: Props) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<SquadSessionResultRow[]>([])
  const [sessionCode, setSessionCode] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setLoading(true)
      setError(null)
      try {
        const data = await fetchSquadSessionResults(sessionId)
        if (cancelled) return
        setSessionCode(data.session.code)
        const sorted = [...data.results].sort((a, b) => {
          const ta = a.total_time ?? Number.POSITIVE_INFINITY
          const tb = b.total_time ?? Number.POSITIVE_INFINITY
          return ta - tb
        })
        setRows(sorted)
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'No se pudieron cargar los resultados del squad.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [sessionId])

  if (loading) {
    return (
      <section className="rounded-2xl border border-white/10 bg-gdh-card p-4 space-y-2">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
      </section>
    )
  }

  if (error) {
    return (
      <section className="rounded-2xl border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-200">
        {error}
      </section>
    )
  }

  if (rows.length === 0) {
    return null
  }

  const leaderTime = rows.find((r) => r.total_time != null)?.total_time ?? null

  return (
    <section className="rounded-2xl border border-gdh-brand/25 bg-gdh-brand/8 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Users size={18} className="text-gdh-brand-highlight" aria-hidden />
            Squad
            {sessionCode ? (
              <span className="font-mono text-xs tracking-wider text-gdh-brand-highlight/90">
                {sessionCode}
              </span>
            ) : null}
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">Comparación grupal de esta bajada</p>
        </div>
        <Trophy size={20} className="text-amber-400 shrink-0" aria-hidden />
      </div>

      <ul className="space-y-2">
        {rows.map((row, rank) => {
          const isMe = row.user_id === currentUserId
          const isCurrentAttempt = currentAttemptId && row.attempt_id === currentAttemptId
          const delta =
            leaderTime != null && row.total_time != null && rank > 0
              ? row.total_time - leaderTime
              : null
          const name = row.full_name?.trim() || 'Rider'

          return (
            <li
              key={row.user_id}
              className={cn(
                'flex items-center gap-3 rounded-xl border px-3 py-2.5',
                isMe || isCurrentAttempt
                  ? 'border-gdh-brand/40 bg-gdh-brand/12'
                  : 'border-white/10 bg-white/5'
              )}
            >
              <span
                className={cn(
                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                  rank === 0 ? 'bg-amber-500/20 text-amber-300' : 'bg-white/10 text-slate-300'
                )}
              >
                {rank + 1}
              </span>
              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-white/15 bg-slate-700">
                {row.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={row.avatar_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
                    {name.slice(0, 1).toUpperCase()}
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-white">
                  {name}
                  {row.role === 'host' ? (
                    <span className="ml-1.5 text-[10px] font-medium uppercase tracking-wide text-gdh-brand-highlight">
                      host
                    </span>
                  ) : null}
                  {isMe ? <span className="ml-1 text-[10px] text-slate-400">(tú)</span> : null}
                </p>
                <p className="text-[11px] text-slate-500">
                  {row.total_time != null ? (
                    <>
                      {formatTimeShort(row.total_time)}
                      {delta != null && delta > 0 ? (
                        <span className="text-amber-200/80"> · +{formatTimeShort(delta)}</span>
                      ) : null}
                      {row.max_speed != null ? ` · máx ${speedKmh(row.max_speed)}` : ''}
                    </>
                  ) : (
                    'Sin intento registrado'
                  )}
                </p>
              </div>
              {row.attempt_id && row.route_id && !isCurrentAttempt ? (
                <Link
                  href={`/dashboard/routes/attempt-stats?attemptId=${encodeURIComponent(row.attempt_id)}&routeId=${encodeURIComponent(row.route_id)}&from=squad`}
                  className="shrink-0 text-[11px] font-semibold text-gdh-brand-highlight hover:underline"
                >
                  Ver
                </Link>
              ) : null}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
