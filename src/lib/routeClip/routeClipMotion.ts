export type ClipLatLng = {
  latitude: number
  longitude: number
  orderIndex?: number
}

export type ClipPoint = { x: number; y: number }

export function sampleTrack(points: ClipLatLng[], max = 160): ClipLatLng[] {
  const sorted = [...points].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
  if (sorted.length <= max) return sorted
  const last = sorted.length - 1
  const out: ClipLatLng[] = []
  for (let i = 0; i < max; i++) {
    out.push(sorted[Math.round((i / (max - 1)) * last)]!)
  }
  return out
}

export function layoutClipPoints(
  points: ClipLatLng[],
  width: number,
  height: number,
  inset: { left: number; top: number; right: number; bottom: number }
): ClipPoint[] | null {
  const sampled = sampleTrack(points)
  if (sampled.length < 2) return null
  const lats = sampled.map((p) => p.latitude)
  const lngs = sampled.map((p) => p.longitude)
  const minLat = Math.min(...lats)
  const maxLat = Math.max(...lats)
  const minLng = Math.min(...lngs)
  const maxLng = Math.max(...lngs)
  const spanLng = Math.max(1e-6, maxLng - minLng)
  const spanLat = Math.max(1e-6, maxLat - minLat)
  const innerW = Math.max(1, width - inset.left - inset.right)
  const innerH = Math.max(1, height - inset.top - inset.bottom)
  return sampled.map((p) => ({
    x: inset.left + ((p.longitude - minLng) / spanLng) * innerW,
    y: inset.top + (1 - (p.latitude - minLat) / spanLat) * innerH,
  }))
}

/**
 * El trazo ocupa casi todo el clip, a ritmo parejo, y al final se queda visible.
 * t va de 0 a 1.
 */
export function routeClipDrawAmount(t: number): number {
  const start = 0.04
  const end = 0.92
  if (t <= start) return 0
  if (t >= end) return 1
  return (t - start) / (end - start)
}

export function pointAtProgress(points: ClipPoint[], amount: number): ClipPoint & { cut: number } {
  const last = points.length - 1
  if (amount <= 0) return { ...points[0]!, cut: 0 }
  if (amount >= 1) return { ...points[last]!, cut: last }
  const f = amount * last
  const i = Math.floor(f)
  const frac = f - i
  const a = points[i]!
  const b = points[Math.min(i + 1, last)]!
  return {
    x: a.x + (b.x - a.x) * frac,
    y: a.y + (b.y - a.y) * frac,
    cut: f,
  }
}

export function clipFileName(name: string, ext: string): string {
  const slug =
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'ruta'
  return `${slug}-blu3.${ext}`
}
