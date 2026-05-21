'use client'

import type { OrganizedRideRecommendations, RideSegmentCoachEntry } from '@/lib/rideSegmentCoach'

function statusLabel(status: RideSegmentCoachEntry['status']) {
  switch (status) {
    case 'riesgo':
      return 'Riesgo alto'
    case 'rapido':
      return 'Rápido'
    case 'lento':
      return 'Mejorable'
    case 'paradas':
      return 'Paradas'
    default:
      return 'En rango'
  }
}

function statusClass(status: RideSegmentCoachEntry['status']) {
  switch (status) {
    case 'riesgo':
      return 'border-red-500/40 text-red-300 bg-red-500/10'
    case 'rapido':
      return 'border-amber-500/40 text-amber-300 bg-amber-500/10'
    case 'lento':
    case 'paradas':
      return 'border-amber-500/35 text-amber-200 bg-amber-500/8'
    default:
      return 'border-gdh-brand/40 text-gdh-brand-highlight bg-gdh-brand/10'
  }
}

function evidenceStrengthLabel(strength: RideSegmentCoachEntry['evidence']['strength']) {
  switch (strength) {
    case 'literature_synthesis':
      return 'Síntesis científica'
    case 'program_design_meta':
      return 'Meta entrenamiento'
    default:
      return 'Consenso de práctica'
  }
}

export function RideSegmentCoachSection({
  organized,
  segments,
  selectedIndex,
  onSelectSegment,
}: {
  organized: OrganizedRideRecommendations
  segments: RideSegmentCoachEntry[]
  selectedIndex: number | null
  onSelectSegment: (idx: number) => void
}) {
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-gdh-brand/25 bg-gdh-brand/8 p-3">
        <h3 className="text-sm font-semibold text-gdh-brand-highlight">Plan global de la bajada</h3>
        <p className="text-sm text-slate-200 mt-1 leading-relaxed">{organized.globalSummary}</p>
        {organized.priorities.length > 0 ? (
          <ul className="mt-2 space-y-1.5 text-sm text-slate-100 list-disc pl-4">
            {organized.priorities.map((p) => (
              <li key={p.slice(0, 48)}>{p}</li>
            ))}
          </ul>
        ) : null}
        <div className="mt-3 rounded-lg border border-white/10 bg-black/20 p-2">
          <p className="text-[11px] uppercase tracking-wide text-slate-400 font-semibold">Próxima sesión</p>
          <ul className="mt-1 space-y-1 text-[12px] text-slate-200 list-decimal pl-4">
            {organized.sessionPlan.map((line) => (
              <li key={line.slice(0, 40)}>{line}</li>
            ))}
          </ul>
        </div>
      </section>

      <div className="space-y-3">
        {segments.map((seg) => {
          const selected = selectedIndex === seg.index
          return (
            <article
              key={`coach-seg-${seg.index}`}
              className={`rounded-xl border p-3 cursor-pointer transition-colors ${
                selected
                  ? 'border-gdh-sun/45 bg-gdh-sun/8'
                  : 'border-white/10 bg-[#0f1520] hover:border-white/20'
              }`}
              onClick={() => onSelectSegment(seg.index)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onSelectSegment(seg.index)
              }}
              role="button"
              tabIndex={0}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-white">
                  {seg.label} · {(seg.startDistanceM / 1000).toFixed(2)}–{(seg.endDistanceM / 1000).toFixed(2)} km
                </p>
                <span
                  className={`text-[11px] px-2 py-1 rounded-full border shrink-0 ${statusClass(seg.status)}`}
                >
                  {statusLabel(seg.status)}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {formatTime(seg.startSec)} – {formatTime(seg.endSec)} · pendiente {seg.slopePct.toFixed(1)}% ·{' '}
                {seg.avgSpeedKmh.toFixed(1)} / {seg.maxSpeedKmh.toFixed(1)} km/h
              </p>
              <p className="text-sm text-slate-100 mt-2 leading-relaxed">{seg.diagnosis_es}</p>
              <div className="mt-2 rounded-md border border-gdh-brand/30 bg-gdh-brand/10 p-2">
                <p className="text-[11px] uppercase tracking-wide text-gdh-brand-highlight font-semibold">
                  Recomendación
                </p>
                <p className="text-[12px] text-slate-100 mt-1 leading-relaxed">{seg.recommendation_es}</p>
              </div>
              <div className="mt-2 rounded-md border border-white/10 bg-black/20 p-2">
                <p className="text-[11px] uppercase tracking-wide text-slate-400 font-semibold">
                  Base · {evidenceStrengthLabel(seg.evidence.strength)}
                </p>
                <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">{seg.evidence.citation_label_es}</p>
                {seg.evidence.practice_cue_es ? (
                  <p className="text-[11px] text-gdh-brand-highlight/90 mt-1 italic">
                    «{seg.evidence.practice_cue_es}»
                  </p>
                ) : null}
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}

function formatTime(sec: number) {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}
