-- Limits on coach requests, found in the review of the data model (issue 33).
-- Nothing stopped a coach from asking one person again and again, or a person from being asked by hundreds of coaches.

-- Assumes READ COMMITTED, the default of Supabase: the count after the lock sees the rows other requests committed.
-- It runs on insert and when a link goes back to pending, otherwise a person could move old links to pending to skip the cap.
-- The code 23514 is a check violation, not a 5xx code, so the app does not report it as a service failure.
CREATE FUNCTION app.limit_pending_coach_requests() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.status <> 'pending' OR (TG_OP = 'UPDATE' AND OLD.status = 'pending') THEN
    RETURN NEW;
  END IF;
  -- Serialize the checks per person and per coach, always in this order, otherwise two requests at once could both pass
  PERFORM pg_advisory_xact_lock(hashtextextended('coach_requests:client:' || NEW.client_id::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('coach_requests:coach:' || NEW.coach_id::text, 0));
  -- The function owner is not subject to row level security, so it counts every coach, not only the caller
  IF (SELECT count(*) FROM public.coach_clients WHERE client_id = NEW.client_id AND status = 'pending') >= 5 THEN
    RAISE EXCEPTION 'too many pending coach requests for this person' USING ERRCODE = '23514';
  END IF;
  IF (SELECT count(*) FROM public.coach_clients WHERE coach_id = NEW.coach_id AND status = 'pending') >= 50 THEN
    RAISE EXCEPTION 'too many pending coach requests from this coach' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.limit_pending_coach_requests() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
CREATE TRIGGER coach_clients_limit_pending BEFORE INSERT OR UPDATE OF status ON public.coach_clients
FOR EACH ROW EXECUTE FUNCTION app.limit_pending_coach_requests();
--> statement-breakpoint

-- A coach cannot erase the decision of a person. A revoked link stays, and because a coach and a person
-- share one row, the coach cannot ask that person again. Only the person can delete it to allow a new request.
DROP POLICY coach_clients_delete ON public.coach_clients;
--> statement-breakpoint
CREATE POLICY coach_clients_delete ON public.coach_clients FOR DELETE TO authenticated
USING (
  client_id = (SELECT auth.uid())
  OR (coach_id = (SELECT auth.uid()) AND status IN ('pending', 'accepted'))
);
--> statement-breakpoint

-- A person sees who is asking before deciding. The coach profile is not readable by the person otherwise,
-- so this function returns only the name of the coach who sent a pending request to the caller.
-- The name is written by the coach and is not verified, the app must say so. It can be null, the short
-- identifier lets the person tell two coaches with the same name apart.
CREATE FUNCTION public.pending_coach_requests()
RETURNS TABLE (link_id uuid, coach_id uuid, coach_name text, coach_short_id text, requested_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT c.id, c.coach_id, p.display_name, left(c.coach_id::text, 8), c.requested_at
  FROM public.coach_clients c
  JOIN public.profiles p ON p.id = c.coach_id AND p.role = 'coach'
  WHERE c.client_id = (SELECT auth.uid()) AND c.status = 'pending'
  ORDER BY c.requested_at
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.pending_coach_requests() FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.pending_coach_requests() TO authenticated;
