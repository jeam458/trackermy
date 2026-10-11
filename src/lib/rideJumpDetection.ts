/**
 * Saltos a partir del GPS que ya graba BLU3.
 * Un vuelo de 3–40 m en menos de ~3.5 s cuenta si hay cresta de altitud
 * o si la velocidad cae en el aire y se recupera al aterrizar.
 * Por debajo de 8 m la cresta tiene que ser más clara: el GPS horizontal
 * ya se mueve esos metros solo por ruido.
 */

export type JumpSample = {
  latitude: number
  longitude: number
  altitude: number | null
  speed: number | null
  timestamp: Date
}

export type DetectedJump = {
  startTime: Date
  endTime: Date
  duration: number
  height: number
  distance: number
  landingSpeed: number
  severity: 'light' | 'medium' | 'hard'
}

const MIN_FLIGHT_M = 3
const MAX_FLIGHT_M = 40
const MIN_AIR_S = 0.3
const MAX_AIR_S = 3.5
const MIN_CREST_M = 0.35
const SHORT_FLIGHT_M = 8
const SHORT_CREST_M = 0.6
const MAX_NET_ALT_M = 3

function haversineMeters(a: JumpSample, b: JumpSample): number {
  const R = 6_371_000
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.latitude * Math.PI) / 180) *
      Math.cos((b.latitude * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

function severity(distance: number, height: number): DetectedJump['severity'] {
  if (distance >= 25 || height >= 2) return 'hard'
  if (distance >= 15 || height >= 1) return 'medium'
  return 'light'
}

function looksLikeJump(points: JumpSample[], start: number, end: number): DetectedJump | null {
  const a = points[start]
  const b = points[end]
  if (!a || !b) return null
  const duration = (b.timestamp.getTime() - a.timestamp.getTime()) / 1000
  if (duration < MIN_AIR_S || duration > MAX_AIR_S) return null
  const distance = haversineMeters(a, b)
  if (distance < MIN_FLIGHT_M || distance > MAX_FLIGHT_M) return null

  const takeoff = a.speed ?? distance / duration
  const landing = b.speed ?? distance / duration
  if (takeoff < 3 && landing < 3) return null

  let peak = -Infinity
  let peakAt = start
  for (let k = start; k <= end; k++) {
    const alt = points[k]?.altitude
    if (alt == null || !Number.isFinite(alt)) continue
    if (alt > peak) {
      peak = alt
      peakAt = k
    }
  }

  const startAlt = a.altitude
  const endAlt = b.altitude
  const hasEnds = startAlt != null && endAlt != null && Number.isFinite(peak)
  const crest = hasEnds ? peak - Math.max(startAlt, endAlt) : 0
  const netAlt = hasEnds ? Math.abs(endAlt - startAlt) : 0
  const interiorPeak = peakAt > start && peakAt < end
  const minCrest = distance < SHORT_FLIGHT_M ? SHORT_CREST_M : MIN_CREST_M
  const altitudeJump = hasEnds && interiorPeak && crest >= minCrest && netAlt < MAX_NET_ALT_M

  let minInterior = Infinity
  for (let k = start + 1; k < end; k++) {
    const speed = points[k]?.speed
    if (speed == null || !Number.isFinite(speed)) continue
    minInterior = Math.min(minInterior, speed)
  }
  const speedDip =
    Number.isFinite(minInterior) &&
    minInterior < Math.min(takeoff, landing) * 0.55 &&
    landing >= takeoff * 0.45 &&
    landing >= 3

  if (!altitudeJump && !speedDip) return null

  const height = altitudeJump ? crest : Math.max(crest, 0.4)
  return {
    startTime: a.timestamp,
    endTime: b.timestamp,
    duration,
    height,
    distance,
    landingSpeed: landing,
    severity: severity(distance, height),
  }
}

export function detectRideJumps(points: JumpSample[]): DetectedJump[] {
  const jumps: DetectedJump[] = []
  let i = 0
  while (i < points.length - 2) {
    let found: DetectedJump | null = null
    let endIndex = i
    const last = Math.min(points.length - 1, i + 5)
    for (let j = i + 2; j <= last; j++) {
      const dt = (points[j]!.timestamp.getTime() - points[i]!.timestamp.getTime()) / 1000
      if (dt > MAX_AIR_S) break
      const hit = looksLikeJump(points, i, j)
      if (hit && (!found || hit.distance > found.distance)) {
        found = hit
        endIndex = j
      }
    }
    if (found) {
      jumps.push(found)
      i = endIndex + 1
    } else {
      i += 1
    }
  }
  return jumps
}
