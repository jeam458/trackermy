-- Permite publicar un squad creado sin señal: el código y la hora de salida
-- ya viajaron en el QR, así que el servidor debe respetarlos.

DROP FUNCTION IF EXISTS public.create_squad_session(UUID, TEXT, BOOLEAN);

CREATE FUNCTION public.create_squad_session(
    p_route_id UUID DEFAULT NULL,
    p_visibility TEXT DEFAULT 'private',
    p_allow_cross_squad_compare BOOLEAN DEFAULT false,
    p_code TEXT DEFAULT NULL,
    p_t0_epoch_ms BIGINT DEFAULT NULL
)
RETURNS public.squad_sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    uid UUID := auth.uid();
    vis TEXT := lower(trim(coalesce(p_visibility, 'private')));
    norm TEXT := upper(trim(coalesce(p_code, '')));
    chosen TEXT;
    row public.squad_sessions;
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;
    IF vis NOT IN ('private', 'public') THEN
        RAISE EXCEPTION 'Visibilidad inválida';
    END IF;

    IF norm <> '' THEN
        IF norm !~ '^[A-Z2-9]{6}$' THEN
            RAISE EXCEPTION 'Código inválido';
        END IF;
        SELECT * INTO row
        FROM public.squad_sessions
        WHERE code = norm
          AND host_user_id = uid
          AND expires_at > NOW()
        ORDER BY created_at DESC
        LIMIT 1;
        IF FOUND THEN
            IF row.t0_epoch_ms IS NULL AND p_t0_epoch_ms IS NOT NULL THEN
                UPDATE public.squad_sessions
                SET t0_epoch_ms = p_t0_epoch_ms
                WHERE id = row.id
                RETURNING * INTO row;
            END IF;
            RETURN row;
        END IF;
        IF EXISTS (
            SELECT 1 FROM public.squad_sessions s
            WHERE s.code = norm
              AND s.status IN ('lobby', 'armed', 'recording')
        ) THEN
            RAISE EXCEPTION 'Código de squad en uso';
        END IF;
        chosen := norm;
    ELSE
        chosen := public.generate_squad_session_code();
    END IF;

    INSERT INTO public.squad_sessions (
        code,
        host_user_id,
        route_id,
        visibility,
        allow_cross_squad_compare,
        t0_epoch_ms
    )
    VALUES (
        chosen,
        uid,
        p_route_id,
        vis,
        CASE WHEN vis = 'public' THEN coalesce(p_allow_cross_squad_compare, true) ELSE false END,
        p_t0_epoch_ms
    )
    RETURNING * INTO row;

    INSERT INTO public.squad_session_members (session_id, user_id, role)
    VALUES (row.id, uid, 'host')
    ON CONFLICT DO NOTHING;

    RETURN row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_squad_session(UUID, TEXT, BOOLEAN, TEXT, BIGINT) TO authenticated;

NOTIFY pgrst, 'reload schema';
