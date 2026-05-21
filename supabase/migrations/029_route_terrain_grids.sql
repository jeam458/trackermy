-- Cuadrícula de terreno por ruta (generada 1×, reutilizada en replays 2D/3D).
-- Fuente inicial: GPS/trazado (TopoExport u otros proveedores pueden rellenar `source` después).

CREATE TABLE IF NOT EXISTS public.route_terrain_grids (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id UUID NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
  bbox JSONB NOT NULL,
  grid_pack JSONB NOT NULL,
  source TEXT NOT NULL DEFAULT 'gps_derived',
  status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('pending', 'ready', 'failed')),
  cell_size_m NUMERIC(8, 2) NOT NULL DEFAULT 40,
  pack_version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT route_terrain_grids_route_id_unique UNIQUE (route_id)
);

CREATE INDEX IF NOT EXISTS idx_route_terrain_grids_route_id ON public.route_terrain_grids(route_id);
CREATE INDEX IF NOT EXISTS idx_route_terrain_grids_status ON public.route_terrain_grids(status);

DROP TRIGGER IF EXISTS update_route_terrain_grids_updated_at ON public.route_terrain_grids;
CREATE TRIGGER update_route_terrain_grids_updated_at
  BEFORE UPDATE ON public.route_terrain_grids
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.route_terrain_grids ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Terrain grid readable for public routes" ON public.route_terrain_grids;
CREATE POLICY "Terrain grid readable for public routes"
  ON public.route_terrain_grids FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.routes r
      WHERE r.id = route_terrain_grids.route_id
        AND (r.is_public = true OR r.created_by = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Terrain grid insert for route owner" ON public.route_terrain_grids;
CREATE POLICY "Terrain grid insert for route owner"
  ON public.route_terrain_grids FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.routes r
      WHERE r.id = route_terrain_grids.route_id
        AND r.created_by = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Terrain grid update for route owner" ON public.route_terrain_grids;
CREATE POLICY "Terrain grid update for route owner"
  ON public.route_terrain_grids FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.routes r
      WHERE r.id = route_terrain_grids.route_id
        AND r.created_by = auth.uid()
    )
  );

-- Cualquier usuario autenticado puede crear la cuadrícula de una ruta pública (primera visita al replay).
DROP POLICY IF EXISTS "Terrain grid insert for public routes" ON public.route_terrain_grids;
CREATE POLICY "Terrain grid insert for public routes"
  ON public.route_terrain_grids FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.routes r
      WHERE r.id = route_terrain_grids.route_id AND r.is_public = true
    )
  );
