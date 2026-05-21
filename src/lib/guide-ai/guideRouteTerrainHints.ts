/**
 * Heurísticas de terreno y micro-consejos para la ficha de ruta (sin inventar datos GPS).
 */

export function terrainLabelFromRoute(
  difficulty: string | null | undefined,
  elevationGainM: number | null | undefined,
  description: string | null | undefined
): string {
  const desc = (description || '').toLowerCase()
  const diff = (difficulty || '').toLowerCase()
  const el = elevationGainM != null && Number.isFinite(elevationGainM) ? elevationGainM : null

  if (/roc|rock|piedr|technical|técn/i.test(desc) || /expert|experto|black|doble/i.test(diff)) {
    return 'tramos técnicos y piedra'
  }
  if (/single|sendero|estrech|narrow/i.test(desc)) {
    return 'single y pasajes estrechos'
  }
  if (/bosque|forest|árbol|arbol|shade/i.test(desc)) {
    return 'bosque y grip variable'
  }
  if (/barro|mud|húmed|humed|wet/i.test(desc)) {
    return 'posible barro o humedad'
  }
  if (el != null && el >= 500) {
    return 'bajada larga con desnivel marcado'
  }
  if (el != null && el >= 250) {
    return 'bajada con pendiente sostenida'
  }
  if (/intermediate|intermedio|medium|medio|blue|azul/i.test(diff)) {
    return 'mix de curvas y tramos rápidos'
  }
  if (/easy|fácil|facil|green|verde|beginner|principiante/i.test(diff)) {
    return 'trazado más abierto y pedaleable'
  }
  return 'trail de montaña'
}

export function routeTerrainTip(
  difficulty: string | null | undefined,
  elevationGainM: number | null | undefined
): string {
  const diff = (difficulty || '').toLowerCase()
  const el = elevationGainM != null && Number.isFinite(elevationGainM) ? elevationGainM : null

  if (/expert|experto|black|doble/i.test(diff) || (el != null && el >= 450)) {
    return 'Priorizá un solo frenaje antes de cada pliegue y margen de línea en piedra.'
  }
  if (/intermediate|intermedio|medium|medio|blue|azul/i.test(diff)) {
    return 'Leé la salida de cada curva antes de acelerar; modulá freno en los enlaces.'
  }
  if (/easy|fácil|facil|green|verde/i.test(diff)) {
    return 'Aprovechá el trazado abierto para fluidez; no frenes de más en rectas.'
  }
  if (el != null && el >= 300) {
    return 'Gestiona el ritmo por bloques: frena claro al inicio del tramo empinado y suelta progresivo.'
  }
  return 'Mirá lejos, un gesto de freno por curva y rodá entre nodos sin parar.'
}
