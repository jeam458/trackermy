import { createClient } from '@/core/infrastructure/supabase/client'
import { normalizeRouteName } from '@/lib/routeName'

export class RouteNameTakenError extends Error {
  constructor() {
    super('Ese nombre ya existe. Elige otro.')
    this.name = 'RouteNameTakenError'
  }
}

export function isRouteNameTakenError(error: unknown): boolean {
  if (error instanceof RouteNameTakenError) return true
  const message = error instanceof Error ? error.message : String(error ?? '')
  return message.includes('route_name_taken') || message.includes('Ese nombre ya existe')
}

/** True si otra ruta, de quien sea, ya usa ese nombre. */
export async function routeNameTaken(name: string, exceptId?: string | null): Promise<boolean> {
  const trimmed = name.trim()
  if (!normalizeRouteName(trimmed)) return false

  const supabase = createClient()
  const { data, error } = await supabase.rpc('route_name_taken', {
    p_name: trimmed,
    p_except_id: exceptId ?? null,
  })
  if (!error && typeof data === 'boolean') return data

  const { data: rows, error: listError } = await supabase
    .from('routes')
    .select('id, name')
    .ilike('name', trimmed)
  if (listError) throw listError
  const key = normalizeRouteName(trimmed)
  return (rows ?? []).some(
    (row) => normalizeRouteName(String(row.name)) === key && String(row.id) !== exceptId
  )
}

export async function assertRouteNameAvailable(name: string, exceptId?: string | null): Promise<void> {
  if (await routeNameTaken(name, exceptId)) throw new RouteNameTakenError()
}

/** Pasa las bajadas de las copias a la ruta que se queda y borra las copias. (Solo online.) */
export async function mergeOwnedDuplicateRoutes(keepId: string, dropIds: string[]): Promise<void> {
  const supabase = createClient()
  const { error } = await supabase.rpc('merge_owned_duplicate_routes', {
    p_keep_id: keepId,
    p_drop_ids: dropIds,
  })
  if (error) throw error
}
