-- Un nombre de ruta, una sola vez. Las copias que ya existen se unifican a mano.

CREATE OR REPLACE FUNCTION public.normalize_route_name(p_name text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT lower(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')));
$$;

CREATE OR REPLACE FUNCTION public.route_name_taken(p_name text, p_except_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.routes AS route
    WHERE public.normalize_route_name(route.name) = public.normalize_route_name(p_name)
      AND public.normalize_route_name(p_name) <> ''
      AND (p_except_id IS NULL OR route.id <> p_except_id)
  );
$$;

REVOKE ALL ON FUNCTION public.route_name_taken(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.route_name_taken(text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.enforce_route_name_unique()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND public.normalize_route_name(NEW.name) = public.normalize_route_name(OLD.name) THEN
    RETURN NEW;
  END IF;
  IF public.route_name_taken(NEW.name, NEW.id) THEN
    RAISE EXCEPTION 'route_name_taken';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS routes_name_unique ON public.routes;
CREATE TRIGGER routes_name_unique
  BEFORE INSERT OR UPDATE OF name ON public.routes
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_route_name_unique();

CREATE OR REPLACE FUNCTION public.merge_owned_duplicate_routes(
  p_keep_id uuid,
  p_drop_ids uuid[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  keep_name text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;
  IF p_drop_ids IS NULL OR cardinality(p_drop_ids) = 0 THEN
    RAISE EXCEPTION 'nothing_to_merge';
  END IF;
  IF p_keep_id = ANY (p_drop_ids) THEN
    RAISE EXCEPTION 'keep_in_drop';
  END IF;

  SELECT public.normalize_route_name(name)
    INTO keep_name
  FROM public.routes
  WHERE id = p_keep_id
    AND created_by = uid;

  IF keep_name IS NULL OR keep_name = '' THEN
    RAISE EXCEPTION 'keep_not_owned';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.routes AS route
    WHERE route.id = ANY (p_drop_ids)
      AND (
        route.created_by <> uid
        OR public.normalize_route_name(route.name) <> keep_name
      )
  ) THEN
    RAISE EXCEPTION 'drop_not_same_name';
  END IF;

  UPDATE public.route_attempts
  SET route_id = p_keep_id
  WHERE route_id = ANY (p_drop_ids);

  IF to_regclass('public.user_routes') IS NOT NULL THEN
    DELETE FROM public.user_routes AS dropped
    WHERE dropped.route_id = ANY (p_drop_ids)
      AND EXISTS (
        SELECT 1
        FROM public.user_routes AS kept
        WHERE kept.user_id = dropped.user_id
          AND kept.route_id = p_keep_id
      );
    UPDATE public.user_routes
    SET route_id = p_keep_id
    WHERE route_id = ANY (p_drop_ids);
  END IF;

  IF to_regclass('public.notifications') IS NOT NULL THEN
    UPDATE public.notifications
    SET route_id = p_keep_id
    WHERE route_id = ANY (p_drop_ids);
  END IF;

  IF to_regclass('public.squad_sessions') IS NOT NULL THEN
    UPDATE public.squad_sessions
    SET route_id = p_keep_id
    WHERE route_id = ANY (p_drop_ids);
  END IF;

  DELETE FROM public.routes
  WHERE id = ANY (p_drop_ids)
    AND created_by = uid;
END;
$$;

REVOKE ALL ON FUNCTION public.merge_owned_duplicate_routes(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.merge_owned_duplicate_routes(uuid, uuid[]) TO authenticated;
