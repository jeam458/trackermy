-- Squad: visibilidad (host), índices de medios locales (sin vídeo en Storage) y stats para comparativas.

-- ============================================
-- 1. Visibilidad y política de transferencia
-- ============================================
ALTER TABLE public.squad_sessions
    ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'private'
        CHECK (visibility IN ('private', 'public')),
    ADD COLUMN IF NOT EXISTS allow_cross_squad_compare BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS media_transfer_policy TEXT NOT NULL DEFAULT 'wifi_only'
        CHECK (media_transfer_policy IN ('wifi_only'));
COMMENT ON COLUMN public.squad_sessions.visibility IS
    'private: solo miembros. public: stats agregadas visibles para comparativas en la misma ruta.';
COMMENT ON COLUMN public.squad_sessions.allow_cross_squad_compare IS
    'Si visibility=public, permite comparar stats con otros squads en la misma route_id.';
COMMENT ON COLUMN public.squad_sessions.media_transfer_policy IS
    'wifi_only: intercambio P2P de vídeos solo en Wi-Fi (no datos móviles).';
CREATE INDEX IF NOT EXISTS idx_squad_sessions_route_public
    ON public.squad_sessions (route_id, finished_at DESC)
    WHERE visibility = 'public' AND status = 'finished';
-- ============================================
-- 2. Índices de medios (metadatos, sin blobs)
-- ============================================
CREATE TABLE IF NOT EXISTS public.squad_media_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES public.squad_sessions(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    content_sha256 TEXT NOT NULL,
    size_bytes BIGINT NOT NULL CHECK (size_bytes > 0),
    duration_sec NUMERIC,
    mime_type TEXT NOT NULL DEFAULT 'video/mp4',
    t0_offset_ms BIGINT,
    chunk_manifest JSONB,
    label TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (session_id, owner_user_id, content_sha256)
);
CREATE INDEX IF NOT EXISTS idx_squad_media_assets_session
    ON public.squad_media_assets (session_id, created_at DESC);
CREATE TABLE IF NOT EXISTS public.squad_media_peers (
    asset_id UUID NOT NULL REFERENCES public.squad_media_assets(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    has_full_copy BOOLEAN NOT NULL DEFAULT false,
    last_seen_wifi_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (asset_id, user_id)
);
-- ============================================
-- 3. Stats agregadas (comparativas públicas)
-- ============================================
CREATE TABLE IF NOT EXISTS public.squad_session_stats (
    session_id UUID PRIMARY KEY REFERENCES public.squad_sessions(id) ON DELETE CASCADE,
    route_id UUID REFERENCES public.routes(id) ON DELETE SET NULL,
    visibility TEXT NOT NULL,
    member_count INTEGER NOT NULL DEFAULT 0,
    spread_sec NUMERIC,
    bunch_pct NUMERIC,
    fastest_total_sec NUMERIC,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_squad_session_stats_route_public
    ON public.squad_session_stats (route_id, recorded_at DESC)
    WHERE visibility = 'public';
-- ============================================
-- 4. RPC: crear sesión con visibilidad
-- ============================================
CREATE OR REPLACE FUNCTION public.create_squad_session(
    p_route_id UUID DEFAULT NULL,
    p_visibility TEXT DEFAULT 'private',
    p_allow_cross_squad_compare BOOLEAN DEFAULT false
)
RETURNS public.squad_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    uid UUID := auth.uid();
    vis TEXT := lower(trim(coalesce(p_visibility, 'private')));
    row public.squad_sessions;
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;
    IF vis NOT IN ('private', 'public') THEN
        RAISE EXCEPTION 'Visibilidad inválida';
    END IF;

    INSERT INTO public.squad_sessions (
        code,
        host_user_id,
        route_id,
        visibility,
        allow_cross_squad_compare
    )
    VALUES (
        public.generate_squad_session_code(),
        uid,
        p_route_id,
        vis,
        CASE WHEN vis = 'public' THEN coalesce(p_allow_cross_squad_compare, true) ELSE false END
    )
    RETURNING * INTO row;

    INSERT INTO public.squad_session_members (session_id, user_id, role)
    VALUES (row.id, uid, 'host')
    ON CONFLICT DO NOTHING;

    RETURN row;
END;
$$;
-- ============================================
-- 5. RPC: registrar índice de medio local
-- ============================================
CREATE OR REPLACE FUNCTION public.register_squad_media_asset(
    p_session_id UUID,
    p_content_sha256 TEXT,
    p_size_bytes BIGINT,
    p_duration_sec NUMERIC DEFAULT NULL,
    p_mime_type TEXT DEFAULT 'video/mp4',
    p_t0_offset_ms BIGINT DEFAULT NULL,
    p_chunk_manifest JSONB DEFAULT NULL,
    p_label TEXT DEFAULT NULL,
    p_has_full_copy BOOLEAN DEFAULT true
)
RETURNS public.squad_media_assets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    uid UUID := auth.uid();
    asset public.squad_media_assets;
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.squad_session_members m
        WHERE m.session_id = p_session_id AND m.user_id = uid AND m.left_at IS NULL
    ) THEN
        RAISE EXCEPTION 'No perteneces a esta sesión';
    END IF;

    INSERT INTO public.squad_media_assets (
        session_id,
        owner_user_id,
        content_sha256,
        size_bytes,
        duration_sec,
        mime_type,
        t0_offset_ms,
        chunk_manifest,
        label
    )
    VALUES (
        p_session_id,
        uid,
        lower(trim(p_content_sha256)),
        p_size_bytes,
        p_duration_sec,
        coalesce(nullif(trim(p_mime_type), ''), 'video/mp4'),
        p_t0_offset_ms,
        p_chunk_manifest,
        nullif(trim(p_label), '')
    )
    ON CONFLICT (session_id, owner_user_id, content_sha256) DO UPDATE SET
        size_bytes = EXCLUDED.size_bytes,
        duration_sec = COALESCE(EXCLUDED.duration_sec, squad_media_assets.duration_sec),
        t0_offset_ms = COALESCE(EXCLUDED.t0_offset_ms, squad_media_assets.t0_offset_ms),
        chunk_manifest = COALESCE(EXCLUDED.chunk_manifest, squad_media_assets.chunk_manifest),
        label = COALESCE(EXCLUDED.label, squad_media_assets.label)
    RETURNING * INTO asset;

    INSERT INTO public.squad_media_peers (asset_id, user_id, has_full_copy, last_seen_wifi_at, updated_at)
    VALUES (asset.id, uid, coalesce(p_has_full_copy, true), NOW(), NOW())
    ON CONFLICT (asset_id, user_id) DO UPDATE SET
        has_full_copy = EXCLUDED.has_full_copy,
        last_seen_wifi_at = CASE WHEN coalesce(p_has_full_copy, true) THEN NOW() ELSE squad_media_peers.last_seen_wifi_at END,
        updated_at = NOW();

    RETURN asset;
END;
$$;
-- ============================================
-- 6. RPC: listar medios de una sesión (miembros)
-- ============================================
CREATE OR REPLACE FUNCTION public.list_squad_session_media(p_session_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    uid UUID := auth.uid();
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.squad_session_members m
        WHERE m.session_id = p_session_id AND m.user_id = uid AND m.left_at IS NULL
    ) THEN
        RAISE EXCEPTION 'No perteneces a esta sesión';
    END IF;

    RETURN (
        SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.created_at DESC), '[]'::jsonb)
        FROM (
            SELECT
                a.*,
                (
                    SELECT COALESCE(jsonb_agg(jsonb_build_object(
                        'user_id', p.user_id,
                        'has_full_copy', p.has_full_copy,
                        'last_seen_wifi_at', p.last_seen_wifi_at
                    )), '[]'::jsonb)
                    FROM public.squad_media_peers p
                    WHERE p.asset_id = a.id AND p.has_full_copy = true
                ) AS seed_peers
            FROM public.squad_media_assets a
            WHERE a.session_id = p_session_id
        ) t
    );
END;
$$;
-- ============================================
-- 7. RPC: comparativas públicas por ruta
-- ============================================
CREATE OR REPLACE FUNCTION public.list_public_squad_comparisons(p_route_id UUID, p_limit INT DEFAULT 20)
RETURNS SETOF public.squad_session_stats
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    RETURN QUERY
    SELECT s.*
    FROM public.squad_session_stats s
    INNER JOIN public.squad_sessions ss ON ss.id = s.session_id
    WHERE s.route_id = p_route_id
      AND s.visibility = 'public'
      AND ss.allow_cross_squad_compare = true
    ORDER BY s.recorded_at DESC
    LIMIT greatest(1, least(coalesce(p_limit, 20), 50));
END;
$$;
-- ============================================
-- 8. RLS
-- ============================================
ALTER TABLE public.squad_media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squad_media_peers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.squad_session_stats ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "squad_media_assets members" ON public.squad_media_assets;
CREATE POLICY "squad_media_assets members"
ON public.squad_media_assets FOR SELECT
USING (
    EXISTS (
        SELECT 1 FROM public.squad_session_members m
        WHERE m.session_id = squad_media_assets.session_id
          AND m.user_id = auth.uid()
          AND m.left_at IS NULL
    )
);
DROP POLICY IF EXISTS "squad_media_peers members" ON public.squad_media_peers;
CREATE POLICY "squad_media_peers members"
ON public.squad_media_peers FOR SELECT
USING (
    EXISTS (
        SELECT 1 FROM public.squad_media_assets a
        INNER JOIN public.squad_session_members m ON m.session_id = a.session_id
        WHERE a.id = squad_media_peers.asset_id
          AND m.user_id = auth.uid()
          AND m.left_at IS NULL
    )
);
DROP POLICY IF EXISTS "squad_session_stats public read" ON public.squad_session_stats;
CREATE POLICY "squad_session_stats public read"
ON public.squad_session_stats FOR SELECT
USING (visibility = 'public' OR EXISTS (
    SELECT 1 FROM public.squad_session_members m
    WHERE m.session_id = squad_session_stats.session_id
      AND m.user_id = auth.uid()
));
GRANT EXECUTE ON FUNCTION public.register_squad_media_asset(UUID, TEXT, BIGINT, NUMERIC, TEXT, BIGINT, JSONB, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_squad_session_media(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_public_squad_comparisons(UUID, INT) TO authenticated;
