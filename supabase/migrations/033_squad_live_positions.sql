-- Posiciones GPS en vivo durante sesión squad (mapa compartido en grabación).

CREATE TABLE IF NOT EXISTS public.squad_member_positions (
    session_id UUID NOT NULL REFERENCES public.squad_sessions(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    speed_mps DOUBLE PRECISION,
    accuracy_m DOUBLE PRECISION,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (session_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_squad_member_positions_session_updated
    ON public.squad_member_positions (session_id, updated_at DESC);

ALTER TABLE public.squad_member_positions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "squad_positions select session members" ON public.squad_member_positions;
CREATE POLICY "squad_positions select session members"
ON public.squad_member_positions FOR SELECT
USING (
    EXISTS (
        SELECT 1
        FROM public.squad_session_members m
        WHERE m.session_id = squad_member_positions.session_id
          AND m.user_id = auth.uid()
          AND m.left_at IS NULL
    )
);

CREATE OR REPLACE FUNCTION public.upsert_squad_member_position(
    p_session_id UUID,
    p_latitude DOUBLE PRECISION,
    p_longitude DOUBLE PRECISION,
    p_speed_mps DOUBLE PRECISION DEFAULT NULL,
    p_accuracy_m DOUBLE PRECISION DEFAULT NULL
)
RETURNS VOID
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
        SELECT 1
        FROM public.squad_session_members m
        WHERE m.session_id = p_session_id
          AND m.user_id = uid
          AND m.left_at IS NULL
    ) THEN
        RAISE EXCEPTION 'No perteneces a esta sesión';
    END IF;

    INSERT INTO public.squad_member_positions (
        session_id, user_id, latitude, longitude, speed_mps, accuracy_m, updated_at
    )
    VALUES (p_session_id, uid, p_latitude, p_longitude, p_speed_mps, p_accuracy_m, NOW())
    ON CONFLICT (session_id, user_id) DO UPDATE SET
        latitude = EXCLUDED.latitude,
        longitude = EXCLUDED.longitude,
        speed_mps = EXCLUDED.speed_mps,
        accuracy_m = EXCLUDED.accuracy_m,
        updated_at = NOW();
END;
$$;

CREATE OR REPLACE FUNCTION public.list_squad_member_positions(p_session_id UUID)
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
        SELECT 1
        FROM public.squad_session_members m
        WHERE m.session_id = p_session_id
          AND m.user_id = uid
          AND m.left_at IS NULL
    ) THEN
        RAISE EXCEPTION 'No perteneces a esta sesión';
    END IF;

    RETURN COALESCE(
        (
            SELECT jsonb_agg(
                jsonb_build_object(
                    'user_id', pos.user_id,
                    'latitude', pos.latitude,
                    'longitude', pos.longitude,
                    'speed_mps', pos.speed_mps,
                    'accuracy_m', pos.accuracy_m,
                    'updated_at', pos.updated_at,
                    'full_name', p.full_name,
                    'avatar_url', p.avatar_url
                )
                ORDER BY pos.updated_at DESC
            )
            FROM public.squad_member_positions pos
            LEFT JOIN public.profiles p ON p.id = pos.user_id
            WHERE pos.session_id = p_session_id
              AND pos.updated_at > NOW() - INTERVAL '3 minutes'
        ),
        '[]'::jsonb
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_squad_member_position(UUID, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_squad_member_positions(UUID) TO authenticated;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.squad_member_positions;
    END IF;
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;
