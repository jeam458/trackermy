import {
  buildReplayMicroZoneLine,
  COACH_BANNED_PHRASES,
  COACH_HUMANIZATION_RUNTIME_VERSION,
  formatCoachBubble,
  sanitizeCoachCopy,
} from '@/lib/guide-ai/coachHumanizationSkill'

describe('coachHumanizationSkill', () => {
  it('expone versión de runtime para el skill Cursor', () => {
    expect(COACH_HUMANIZATION_RUNTIME_VERSION).toMatch(/^\d+$/)
  })

  it('elimina frases baneadas del copy', () => {
    const raw = '¡Qué grande! Vas a 32 km/h; podés soltar un poco.'
    const out = sanitizeCoachCopy(raw)
    expect(out.toLowerCase()).not.toMatch(/qué grande/)
    expect(out).toContain('32 km/h')
  })

  it('formatCoachBubble respeta límites', () => {
    const { title, subtitle } = formatCoachBubble({
      title: 'T'.repeat(80),
      subtitle: 'S'.repeat(300),
      maxTitle: 56,
      maxSubtitle: 230,
    })
    expect(title.length).toBeLessThanOrEqual(56)
    expect(subtitle.length).toBeLessThanOrEqual(230)
  })

  it('plantillas de micro-zona no contienen patrones baneados', () => {
    const zones = [
      'subida',
      'bajada_empinada',
      'bajada_suave',
      'plano_largo',
      'curva_tecnica',
      'ritmo_alto',
      'ritmo_bajo',
      'neutral',
    ] as const
    for (const z of zones) {
      const line = buildReplayMicroZoneLine(z, 28, null)
      for (const re of COACH_BANNED_PHRASES) {
        expect(line).not.toMatch(re)
      }
      expect(line.length).toBeGreaterThan(12)
    }
  })
})
