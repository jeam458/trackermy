-- Resultados agregados de una sesión squad (ranking del grupo).

CREATE OR REPLACE FUNCTION public.get_squad_session_results(p_session_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    uid UUID := auth.uid();
    sess public.squad_sessions;
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado';
    END IF;

    SELECT * INTO sess FROM public.squad_sessions WHERE id = p_session_id;
    IF sess IS NULL THEN
        RAISE EXCEPTION 'Sesión no encontrada';
    END IF;

    IF sess.host_user_id <> uid AND NOT EXISTS (
        SELECT 1 FROM public.squad_session_members m
        WHERE m.session_id = p_session_id AND m.user_id = uid AND m.left_at IS NULL
    ) THEN
        RAISE EXCEPTION 'No perteneces a esta sesión';
    END IF;

    RETURN jsonb_build_object(
        'session', to_jsonb(sess),
        'results', COALESCE(
            (
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'user_id', m.user_id,
                        'role', m.role,
                        'attempt_id', m.attempt_id,
                        'full_name', p.full_name,
                        'avatar_url', p.avatar_url,
                        'total_time', ra.total_time,
                        'distance', ra.distance,
                        'max_speed', ra.max_speed,
                        'paused_time_seconds', ra.paused_time_seconds,
                        'route_id', ra.route_id
                    )
                    ORDER BY ra.total_time ASC NULLS LAST, m.joined_at
                )
                FROM public.squad_session_members m
                LEFT JOIN public.profiles p ON p.id = m.user_id
                LEFT JOIN public.route_attempts ra ON ra.id = m.attempt_id
                WHERE m.session_id = p_session_id AND m.left_at IS NULL
            ),
            '[]'::jsonb
        )
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_squad_session_results(UUID) TO authenticated;
