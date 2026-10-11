-- Una sola firma de create_squad_session + GRANT.
-- 032 añadió (uuid, text, boolean) sin quitar (uuid) ni conceder EXECUTE,
-- y PostgREST falla con PGRST202/PGRST203 al crear el squad.

ALTER TABLE public.squad_sessions
    ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'private',
    ADD COLUMN IF NOT EXISTS allow_cross_squad_compare BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS media_transfer_policy TEXT NOT NULL DEFAULT 'wifi_only';

DROP FUNCTION IF EXISTS public.create_squad_session(UUID);
DROP FUNCTION IF EXISTS public.create_squad_session(UUID, TEXT, BOOLEAN);

CREATE FUNCTION public.create_squad_session(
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

GRANT EXECUTE ON FUNCTION public.create_squad_session(UUID, TEXT, BOOLEAN) TO authenticated;

NOTIFY pgrst, 'reload schema';
