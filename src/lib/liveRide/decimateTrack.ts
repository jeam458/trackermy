/** Trazo corto para el mapa en vivo. El recorrido completo vive en la base local. */
export function decimateTrackForDisplay<T extends { latitude: number; longitude: number }>(
  points: T[],
  max: number
): T[] {
  const clean = points.filter(
    (p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude)
  )
  if (max < 2 || clean.length <= max) return clean.slice()

  const out: T[] = []
  const last = clean.length - 1
  const step = last / (max - 1)
  let prev = -1
  for (let i = 0; i < max; i++) {
    const idx = Math.min(last, Math.round(i * step))
    if (idx === prev) continue
    prev = idx
    out.push(clean[idx]!)
  }
  if (out[out.length - 1] !== clean[last]) out.push(clean[last]!)
  return out
}
