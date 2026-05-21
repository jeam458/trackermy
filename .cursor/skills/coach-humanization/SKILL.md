---
name: coach-humanization
description: >-
  Humanizar copy del coach/pet PATT: tono Trail Buddy adulto, tuteo, datos reales,
  una acción por mensaje. Usar al editar replay en vivo, globos del guía, prompts
  LLM, rideSegmentCoach o humanInteractionSkill. La fuente de verdad en código es
  src/lib/guide-ai/coachHumanizationSkill.ts — no duplicar reglas en otros archivos.
---

# Coach humanization (PATT / GuardDH)

## Fuente de verdad (runtime)

| Qué | Dónde |
|-----|--------|
| Reglas + plantillas replay | `src/lib/guide-ai/coachHumanizationSkill.ts` |
| Prompt LLM (bloque unificado) | `COACH_HUMANIZATION_FOR_LLM_PROMPT` → inyectado en `guidePromptBuild.ts` |
| Replay instantáneo | `replayLiveCoach.ts` + sincronía `replayCoachSync.ts` (mismo `elapsed_sec` que el mapa) |
| Interacción general (ya existía) | `humanInteractionSkill.ts` — re-exportado por el skill |

**Versión:** `COACH_HUMANIZATION_RUNTIME_VERSION` en el módulo runtime.

## Cuándo usar este skill

- Mensajes del pet en dashboard, ficha de ruta, replay, stats.
- Nuevas micro-zonas o tramos en replay.
- Cambiar tono global del guía (voz warm/direct/mentor sigue en `getGuideVoiceProfileAddon`).
- Revisar que no haya copy “robot” o infantil en español.

## Checklist (obligatorio al tocar copy)

1. **Tuteo** (“vos”); sin “bienvenido a esta pantalla” ni meta “estoy leyendo…”.
2. **Una prioridad** por globo: reconocer (dato/tramo) → ajustar (acción) → opcional refuerzo breve.
3. **Datos reales** del JSON/GPS; si falta un número, decirlo en una frase, no inventar.
4. **Sugerencias**, no órdenes (“podés…”, “si te cierra…”), salvo riesgo claro.
5. Pasar strings por `sanitizeCoachCopy` o `formatCoachBubble` del runtime.
6. Añadir test en `coachHumanizationSkill.test.ts` si agregás plantillas nuevas (`npx jest src/lib/guide-ai/coachHumanizationSkill.test.ts`).

## Skills relacionados (no sustituyen este)

| Skill | Rol |
|-------|-----|
| `impeccable` | UI visual y copy de producto en pantallas |
| `ui-ux-pro-max` | Jerarquía, estados, microcopy de interfaz |
| `writing-skills` | Docs/README/commits, no runtime del pet |
| `humanInteractionSkill.ts` | Bloques base; importados por coach-humanization |

## Anti-patrones

- Duplicar frases de tono en `replayLiveCoach.ts` sin importar el skill.
- LLM en cada tick de replay (usar runtime instantáneo + skill).
- Elogios vacíos, sarcasmo, comparar con “los buenos”.
- Prometer resultados (“vas a ganar seguro”).

## Flujo agente

1. Leer este SKILL.
2. Editar **solo** `coachHumanizationSkill.ts` (plantillas/reglas) o consumidores que importen de ahí.
3. Correr `yarn test coachHumanizationSkill` (o el script de test del repo).
4. Verificar `guidePromptBuild` sigue incluyendo `[SKILL_COACH_HUMANIZATION]`.
