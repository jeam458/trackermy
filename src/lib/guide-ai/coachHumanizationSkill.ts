/**
 * Skill de humanización del coach — **fuente de verdad en runtime**.
 *
 * Cursor: `.cursor/skills/coach-humanization/SKILL.md`
 * Regla: `.cursor/rules/coach-humanization.mdc`
 *
 * Todo copy del pet/guía (replay en vivo, globos, prompts LLM) debe pasar por
 * helpers de este módulo o importar sus bloques de prompt. No duplicar tono en
 * archivos sueltos.
 */
import {
  COACHING_CONTEXT_RULES,
  COACH_TURN_MEMORY_PROMPT_RULES,
  CONTEXT_REACTION_SKILL,
  GUIDE_NATURAL_INTERACTION_FLOW,
  HUMAN_INTERACTION_PRINCIPLES,
  PET_CONNECTIVITY_VOICE,
  PET_INTERACTIVE_ANALYSIS_CONTRACT,
  PET_VISUAL_BRIDGE,
  SOCIAL_ACCEPTABILITY_RULES,
  TRAIL_BUDDY_IDENTITY,
} from '@/lib/guide-ai/humanInteractionSkill'
import {
  COACH_SKILL_RULES,
  COACH_SKILL_TECHNIQUE_BASE,
} from '@/lib/coach/coachSkillProtocol'
import type { RideSegmentCoachEntry } from '@/lib/rideSegmentCoach'

export type ReplayMicroZone =
  | 'subida'
  | 'bajada_empinada'
  | 'bajada_suave'
  | 'plano_largo'
  | 'curva_tecnica'
  | 'ritmo_alto'
  | 'ritmo_bajo'
  | 'neutral'

/** Versión del contrato; subir si cambian plantillas o reglas de voz. */
export const COACH_HUMANIZATION_RUNTIME_VERSION = '1'

/** Frases prohibidas (tono robótico / infantil / call center). */
export const COACH_BANNED_PHRASES: readonly RegExp[] = [
  /¡?\s*qué\s+grande/i,
  /sos\s+un\s+campe[oó]n/i,
  /bienvenid[oa]\s+a\s+esta\s+pantalla/i,
  /estoy\s+leyendo/i,
  /en\s+un\s+momento\s+sintetizo/i,
  /como\s+coach\s+ai/i,
  /como\s+inteligencia\s+artificial/i,
]

export const COACH_HUMANIZATION_FOR_LLM_PROMPT = [
  '--- SKILL coach-humanization (runtime v' + COACH_HUMANIZATION_RUNTIME_VERSION + ') ---',
  HUMAN_INTERACTION_PRINCIPLES,
  GUIDE_NATURAL_INTERACTION_FLOW,
  TRAIL_BUDDY_IDENTITY,
  COACHING_CONTEXT_RULES,
  SOCIAL_ACCEPTABILITY_RULES,
  COACH_SKILL_RULES,
  COACH_SKILL_TECHNIQUE_BASE,
  'Replay en vivo: reconocer → dato (km/h, %, tramo) → una acción; compará con TU intento, no con otros riders; sugerí (“podés…”) salvo riesgo claro.',
].join('\n')

/** Bloques ya usados en `guidePromptBuild` (re-export para un solo import). */
export {
  HUMAN_INTERACTION_PRINCIPLES,
  GUIDE_NATURAL_INTERACTION_FLOW,
  TRAIL_BUDDY_IDENTITY,
  COACHING_CONTEXT_RULES,
  SOCIAL_ACCEPTABILITY_RULES,
  CONTEXT_REACTION_SKILL,
  PET_CONNECTIVITY_VOICE,
  PET_VISUAL_BRIDGE,
  PET_INTERACTIVE_ANALYSIS_CONTRACT,
  COACH_TURN_MEMORY_PROMPT_RULES,
  COACH_SKILL_RULES,
  COACH_SKILL_TECHNIQUE_BASE,
}

export function sanitizeCoachCopy(text: string): string {
  let t = text.replace(/\s+/g, ' ').trim()
  for (const re of COACH_BANNED_PHRASES) {
    if (re.test(t)) {
      t = t.replace(re, '').replace(/\s+/g, ' ').trim()
    }
  }
  return t
}

export function formatCoachBubble(parts: {
  title: string
  subtitle: string
  maxTitle?: number
  maxSubtitle?: number
}): { title: string; subtitle: string } {
  const maxTitle = parts.maxTitle ?? 56
  const maxSubtitle = parts.maxSubtitle ?? 230
  const title = sanitizeCoachCopy(parts.title).slice(0, maxTitle)
  const subtitle = sanitizeCoachCopy(parts.subtitle).slice(0, maxSubtitle)
  return { title: title || 'Acá en la línea', subtitle: subtitle || 'Seguí el trazado; mirá la salida de la curva.' }
}

export function formatSpeedBandLine(v: number, seg: RideSegmentCoachEntry | null): string {
  if (!seg) return `Vas a ${v.toFixed(1)} km/h.`
  if (v < seg.targetMinKmh - 1) {
    return `Vas a ${v.toFixed(1)} km/h; en este tramo podrías rodar ${seg.targetMinKmh}–${seg.targetMaxKmh} sin apurarte.`
  }
  if (v > seg.targetMaxKmh + 2) {
    return `Vas a ${v.toFixed(1)} km/h; el rango cómodo acá es ${seg.targetMinKmh}–${seg.targetMaxKmh} (tu pico en el tramo ${seg.maxSpeedKmh.toFixed(0)}).`
  }
  return `Vas a ${v.toFixed(1)} km/h, en el rango ${seg.targetMinKmh}–${seg.targetMaxKmh} de este tramo.`
}

export function buildReplaySegmentHook(seg: RideSegmentCoachEntry): string {
  switch (seg.status) {
    case 'lento':
    case 'paradas':
      return `En ${seg.label} se te cortó la fluidez. `
    case 'riesgo':
    case 'rapido':
      return `En ${seg.label} te pasaste del ritmo que conviene acá. `
    default:
      return `Buen bloque en ${seg.label}. `
  }
}

/**
 * Copy por micro-zona de replay — tono Trail Buddy (tuteo, dato, una acción).
 * Usado por `replayLiveCoach.ts` y tests del skill.
 */
export function buildReplayMicroZoneLine(
  zone: ReplayMicroZone,
  v: number | null,
  seg: RideSegmentCoachEntry | null
): string {
  const speed = v != null ? formatSpeedBandLine(v, seg) : null
  let line: string
  switch (zone) {
    case 'subida':
      line =
        'Subida: no compares con la bajada; cadencia estable y mirá unos metros adelante para no clavar la rueda.'
      break
    case 'bajada_empinada':
      line = speed
        ? `${speed} Un frenaje claro antes del pliegue; cuerpo atrás y mirada a la salida.`
        : 'Pendiente fuerte: frena al inicio del tramo y soltá progresivo, no a tirones.'
      break
    case 'bajada_suave':
      line = speed
        ? `${speed} Dejá rodar; manos sueltas.`
        : 'Bajada suave: cargá la delantera sin frenar en pleno giro.'
      break
    case 'plano_largo':
      line = speed
        ? `Recta larga: ${speed} Si hay grip, soltá un poco antes de la próxima curva.`
        : 'Tramo llanito: mirá lejos y prepará la curva sin peralte.'
      break
    case 'curva_tecnica':
      line = 'Curva sin berm: entrada ancha, un gesto de freno antes del ápice; no frenes dentro del giro.'
      break
    case 'ritmo_alto':
      line = speed
        ? `${speed} Priorizá línea y margen antes que sumar km/h.`
        : 'Ritmo alto: revisá si frenás tarde; la salida se gana con la mirada.'
      break
    case 'ritmo_bajo':
      line = speed
        ? `${speed} ¿Freno de más o línea cerrada? Probá soltar donde veas despejado.`
        : 'Vas justo: si el tramo lo permite, un poco más de confianza en el recto.'
      break
    default:
      line = speed ?? 'Seguí la línea; mirá la salida de cada curva antes de acelerar.'
  }
  return sanitizeCoachCopy(line)
}

export function replayMicroZoneTitle(zone: ReplayMicroZone): string {
  const titles: Record<ReplayMicroZone, string> = {
    subida: 'Subida · cadencia',
    bajada_empinada: 'Bajada · un frenaje',
    bajada_suave: 'Bajada · soltá rodar',
    plano_largo: 'Recta · podés soltar',
    curva_tecnica: 'Curva · entrada ancha',
    ritmo_alto: 'Ritmo alto · margen',
    ritmo_bajo: 'Vas justo · mirá salida',
    neutral: 'Acá en la línea',
  }
  return titles[zone]
}
