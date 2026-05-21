import type { SupabaseClient } from '@supabase/supabase-js'
import type { GuideRouteDetailSummary, GuideRankingSummary } from '@/lib/guide-ai/types'

function getWeekRange(now = new Date()) {
  const d = new Date(now)
  const day = d.getDay()
  const diffToMonday = (day + 6) % 7
  const start = new Date(d)
  start.setHours(0, 0, 0, 0)
  start.setDate(d.getDate() - diffToMonday)
  const end = new Date(start)
  end.setDate(start.getDate() + 6)
  end.setHours(23, 59, 59, 999)
  return { start, end }
}

async function fetchWeeklyRanking(
  supabase: SupabaseClient,
  userId: string,
  routeId: string
): Promise<GuideRankingSummary> {
  const week = getWeekRange()
  const weekStartIso = week.start.toISOString()
  const weekEndIso = week.end.toISOString()

  const { count: publicN } = await supabase
    .from('route_attempts')
    .select('*', { count: 'exact', head: true })
    .eq('route_id', routeId)
    .eq('is_public', true)
    .gte('completed_at', weekStartIso)
    .lte('completed_at', weekEndIso)

  let myRank: number | null = null
  let myBestTimeSec: number | null = null
  let myBestInLeaderboard = false

  const { data: myBest } = await supabase
    .from('route_attempts')
    .select('id, total_time')
    .eq('route_id', routeId)
    .eq('user_id', userId)
    .eq('is_public', true)
    .gte('completed_at', weekStartIso)
    .lte('completed_at', weekEndIso)
    .order('total_time', { ascending: true })
    .limit(1)
    .maybeSingle()

  if (myBest && typeof (myBest as { total_time?: unknown }).total_time === 'number') {
    myBestTimeSec = Number((myBest as { total_time: number }).total_time)
    const { count: faster } = await supabase
      .from('route_attempts')
      .select('*', { count: 'exact', head: true })
      .eq('route_id', routeId)
      .eq('is_public', true)
      .lt('total_time', myBestTimeSec)
      .gte('completed_at', weekStartIso)
      .lte('completed_at', weekEndIso)
    myRank = (faster ?? 0) + 1
  }

  return {
    window: 'weekly',
    publicAttemptCount: typeof publicN === 'number' ? publicN : 0,
    myRank,
    myBestTimeSec,
    myBestInLoadedLeaderboardTop: myBestInLeaderboard,
  }
}

/** Datos de récord, intentos y ranking para el coach en ficha de ruta. */
export async function fetchGuideRouteDetailSummary(
  supabase: SupabaseClient,
  userId: string,
  routeId: string
): Promise<{ routeDetailSummary: GuideRouteDetailSummary; rankingSummary: GuideRankingSummary }> {
  const [{ data: routeBest }, { data: myBest }, { count: publicCount }, { count: myCount }] =
    await Promise.all([
      supabase
        .from('route_attempts')
        .select('total_time')
        .eq('route_id', routeId)
        .eq('is_public', true)
        .not('total_time', 'is', null)
        .order('total_time', { ascending: true })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('route_attempts')
        .select('total_time')
        .eq('route_id', routeId)
        .eq('user_id', userId)
        .eq('is_public', true)
        .not('total_time', 'is', null)
        .order('total_time', { ascending: true })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('route_attempts')
        .select('*', { count: 'exact', head: true })
        .eq('route_id', routeId)
        .eq('is_public', true),
      supabase
        .from('route_attempts')
        .select('*', { count: 'exact', head: true })
        .eq('route_id', routeId)
        .eq('user_id', userId)
        .eq('is_public', true),
    ])

  const routeRecordTimeSec =
    routeBest && typeof (routeBest as { total_time?: unknown }).total_time === 'number'
      ? Number((routeBest as { total_time: number }).total_time)
      : null

  const myBestTimeSec =
    myBest && typeof (myBest as { total_time?: unknown }).total_time === 'number'
      ? Number((myBest as { total_time: number }).total_time)
      : null

  let myRankAmongPublic: number | null = null
  if (myBestTimeSec != null) {
    const { count: faster } = await supabase
      .from('route_attempts')
      .select('*', { count: 'exact', head: true })
      .eq('route_id', routeId)
      .eq('is_public', true)
      .lt('total_time', myBestTimeSec)
    myRankAmongPublic = (faster ?? 0) + 1
  }

  const rankingSummary = await fetchWeeklyRanking(supabase, userId, routeId)

  return {
    routeDetailSummary: {
      routeRecordTimeSec,
      myBestTimeSec,
      myRankAmongPublic,
      publicAttemptCount: typeof publicCount === 'number' ? publicCount : 0,
      myPublicAttemptCount: typeof myCount === 'number' ? myCount : 0,
    },
    rankingSummary,
  }
}
