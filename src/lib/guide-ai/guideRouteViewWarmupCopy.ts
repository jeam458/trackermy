import type { GuideContext } from '@/lib/guide-ai/types'
import { sanitizeCoachCopy } from '@/lib/guide-ai/coachHumanizationSkill'
import { routeTerrainTip, terrainLabelFromRoute } from '@/lib/guide-ai/guideRouteTerrainHints'

type RouteViewWarmupInput = Pick<
  GuideContext,
  'currentRoute' | 'routeTrackPointCount' | 'routeDetailSummary' | 'rankingSummary'
>

function oneLineDescription(raw: string | null | undefined, max = 100): string {
  const t = (raw || '').trim().replace(/\s+/g, ' ')
  if (!t) return ''
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`
}

export function formatRouteRaceTime(totalSec: number): string {
  const s = Math.max(0, totalSec)
  const whole = Math.floor(s)
  const m = Math.floor(whole / 60)
  const sec = whole % 60
  const cs = Math.floor((s % 1) * 100)
  if (cs > 0) return `${m}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`
  return `${m}:${String(sec).padStart(2, '0')}`
}

/** Texto rico para warmup / fallback en ficha de ruta (máx. ~280 caracteres). */
export function buildRouteViewWarmupDetail(ctx: RouteViewWarmupInput, maxLen = 280): string {
  const cr = ctx.currentRoute
  if (!cr) return ''

  const km =
    cr.distanceKm != null && Number.isFinite(Number(cr.distanceKm)) ? Number(cr.distanceKm) : null
  const el =
    cr.elevationGainM != null && Number.isFinite(Number(cr.elevationGainM))
      ? Math.round(Number(cr.elevationGainM))
      : null
  const diff = cr.difficulty?.trim() || null
  const pts =
    ctx.routeTrackPointCount != null && ctx.routeTrackPointCount > 0 ? ctx.routeTrackPointCount : null
  const rd = ctx.routeDetailSummary
  const rk = ctx.rankingSummary

  const metricParts: string[] = []
  if (km != null) metricParts.push(`${km.toFixed(1)} km`)
  if (el != null && el > 0) metricParts.push(`+${el} m desnivel`)
  if (diff) metricParts.push(diff)
  if (pts != null) metricParts.push(`${pts} pts trazado`)

  const timeParts: string[] = []
  if (rd?.routeRecordTimeSec != null) {
    timeParts.push(`récord ruta ${formatRouteRaceTime(rd.routeRecordTimeSec)}`)
  } else if (rd && rd.publicAttemptCount === 0) {
    timeParts.push('aún sin récord público')
  }
  if (rd?.myBestTimeSec != null) {
    const rankBit =
      rd.myRankAmongPublic != null && rd.myRankAmongPublic > 0
        ? ` · vos #${rd.myRankAmongPublic}`
        : ''
    timeParts.push(`tu mejor ${formatRouteRaceTime(rd.myBestTimeSec)}${rankBit}`)
  } else if (rd && rd.myPublicAttemptCount === 0) {
    timeParts.push('sin intentos públicos tuyos aún')
  }

  const weeklyParts: string[] = []
  if (rk && rk.window === 'weekly' && rk.publicAttemptCount > 0) {
    weeklyParts.push(`${rk.publicAttemptCount} bajadas esta semana`)
    if (rk.myRank != null && rk.myBestTimeSec != null) {
      weeklyParts.push(`semana: #${rk.myRank} · ${formatRouteRaceTime(rk.myBestTimeSec)}`)
    }
  }

  const terrain = terrainLabelFromRoute(cr.difficulty, cr.elevationGainM, cr.description)
  const tip = routeTerrainTip(cr.difficulty, cr.elevationGainM)
  const desc = oneLineDescription(cr.description, 88)

  const segments = [
    metricParts.length ? metricParts.join(' · ') : '',
    timeParts.length ? timeParts.join(' · ') : '',
    weeklyParts.length ? weeklyParts.join(' · ') : '',
    desc ? `Terreno: ${desc}` : terrain ? `Terreno: ${terrain}` : '',
    tip ? `Tip: ${tip}` : '',
  ].filter(Boolean)

  const joined = sanitizeCoachCopy(segments.join(' — '))
  if (joined.length <= maxLen) return joined
  return `${joined.slice(0, maxLen - 1)}…`
}
