CREATE TYPE "public"."discomfort_zone" AS ENUM('neck', 'shoulder', 'elbow', 'wrist', 'upper_back', 'lower_back', 'hip', 'knee', 'ankle', 'foot', 'other');--> statement-breakpoint
CREATE TABLE "check_in_discomforts" (
	"check_in_id" uuid NOT NULL,
	"zone" "discomfort_zone" NOT NULL,
	"intensity" smallint NOT NULL,
	CONSTRAINT "check_in_discomforts_pk" PRIMARY KEY("check_in_id","zone"),
	CONSTRAINT "check_in_discomforts_intensity_range" CHECK ("check_in_discomforts"."intensity" BETWEEN 1 AND 10)
);
--> statement-breakpoint
CREATE TABLE "daily_check_ins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"checked_on" date NOT NULL,
	"sleep_hours" numeric(3, 1),
	"sleep_quality" smallint,
	"session_effort" smallint,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_check_ins_one_per_day" UNIQUE("user_id","checked_on"),
	CONSTRAINT "daily_check_ins_day_range" CHECK ("daily_check_ins"."checked_on" >= DATE '2020-01-01'),
	CONSTRAINT "daily_check_ins_sleep_hours_range" CHECK ("daily_check_ins"."sleep_hours" IS NULL OR ("daily_check_ins"."sleep_hours" BETWEEN 0 AND 24)),
	CONSTRAINT "daily_check_ins_sleep_quality_range" CHECK ("daily_check_ins"."sleep_quality" IS NULL OR ("daily_check_ins"."sleep_quality" BETWEEN 1 AND 5)),
	CONSTRAINT "daily_check_ins_effort_range" CHECK ("daily_check_ins"."session_effort" IS NULL OR ("daily_check_ins"."session_effort" BETWEEN 1 AND 10)),
	CONSTRAINT "daily_check_ins_notes_len" CHECK ("daily_check_ins"."notes" IS NULL OR char_length("daily_check_ins"."notes") <= 500)
);
--> statement-breakpoint
ALTER TABLE "check_in_discomforts" ADD CONSTRAINT "check_in_discomforts_check_in_id_daily_check_ins_id_fk" FOREIGN KEY ("check_in_id") REFERENCES "public"."daily_check_ins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_check_ins" ADD CONSTRAINT "daily_check_ins_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- Row level security. The check-in is sensitive health data entered by the person: owner only.
-- There is no coach scope for it (ADR 0010), so app.coach_can is deliberately not used. Admins get nothing either.
ALTER TABLE public.daily_check_ins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.check_in_discomforts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- Column grants: the owner, the day and the creation time never change after the insert
GRANT SELECT, INSERT, DELETE ON public.daily_check_ins TO authenticated;
GRANT UPDATE (sleep_hours, sleep_quality, session_effort, notes) ON public.daily_check_ins TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.check_in_discomforts TO authenticated;
GRANT UPDATE (intensity) ON public.check_in_discomforts TO authenticated;
--> statement-breakpoint

CREATE POLICY daily_check_ins_select ON public.daily_check_ins FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

-- A day cannot be later than tomorrow in UTC, which is the latest day anywhere on Earth (UTC+14)
CREATE POLICY daily_check_ins_insert ON public.daily_check_ins FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND checked_on <= (timezone('UTC', now()))::date + 1);

CREATE POLICY daily_check_ins_update ON public.daily_check_ins FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY daily_check_ins_delete ON public.daily_check_ins FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));
--> statement-breakpoint

-- Discomforts have no owner column, the owner is the one of the check-in. The subquery runs under the
-- policies of daily_check_ins, so a check-in of someone else is not visible and nothing can be attached to it
CREATE POLICY check_in_discomforts_select ON public.check_in_discomforts FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.daily_check_ins c WHERE c.id = check_in_discomforts.check_in_id AND c.user_id = (SELECT auth.uid())));

CREATE POLICY check_in_discomforts_insert ON public.check_in_discomforts FOR INSERT TO authenticated
WITH CHECK (EXISTS (SELECT 1 FROM public.daily_check_ins c WHERE c.id = check_in_discomforts.check_in_id AND c.user_id = (SELECT auth.uid())));

CREATE POLICY check_in_discomforts_update ON public.check_in_discomforts FOR UPDATE TO authenticated
USING (EXISTS (SELECT 1 FROM public.daily_check_ins c WHERE c.id = check_in_discomforts.check_in_id AND c.user_id = (SELECT auth.uid())))
WITH CHECK (EXISTS (SELECT 1 FROM public.daily_check_ins c WHERE c.id = check_in_discomforts.check_in_id AND c.user_id = (SELECT auth.uid())));

CREATE POLICY check_in_discomforts_delete ON public.check_in_discomforts FOR DELETE TO authenticated
USING (EXISTS (SELECT 1 FROM public.daily_check_ins c WHERE c.id = check_in_discomforts.check_in_id AND c.user_id = (SELECT auth.uid())));
--> statement-breakpoint

-- The whole save in one transaction: the check-in of the day and its discomforts. SECURITY INVOKER, so the
-- policies and checks of both tables apply to every row. The owner is always auth.uid(), never an argument.
-- The day comes from the server action, which computes it in the time zone of the person. It is validated here
-- with the same rule as the insert policy. The discomforts are a json array of {zone, intensity}, zones that are
-- not in the list are removed in the same transaction, so a failure leaves the scalars and the zones as they were.
CREATE FUNCTION public.save_check_in(
  p_day date,
  p_sleep_hours numeric,
  p_sleep_quality smallint,
  p_session_effort smallint,
  p_notes text,
  p_discomforts jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_user uuid := (SELECT auth.uid());
  v_id uuid;
  v_zones public.discomfort_zone[];
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_day IS NULL OR p_day > (timezone('UTC', now()))::date + 1 THEN
    RAISE EXCEPTION 'the day cannot be later than tomorrow' USING ERRCODE = '23514';
  END IF;
  IF p_discomforts IS NULL OR jsonb_typeof(p_discomforts) <> 'array' OR jsonb_array_length(p_discomforts) > 11 THEN
    RAISE EXCEPTION 'discomforts must be a list of at most 11 entries' USING ERRCODE = '23514';
  END IF;

  -- Every entry must be an object with a zone and an intensity, otherwise the error would be a cast failure
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_discomforts) AS e
    WHERE jsonb_typeof(e) <> 'object' OR NOT (e ? 'zone') OR NOT (e ? 'intensity')
  ) THEN
    RAISE EXCEPTION 'each discomfort must be an object with a zone and an intensity' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.daily_check_ins AS c (user_id, checked_on, sleep_hours, sleep_quality, session_effort, notes)
  VALUES (v_user, p_day, p_sleep_hours, p_sleep_quality, p_session_effort, p_notes)
  ON CONFLICT (user_id, checked_on) DO UPDATE
    SET sleep_hours = EXCLUDED.sleep_hours,
        sleep_quality = EXCLUDED.sleep_quality,
        session_effort = EXCLUDED.session_effort,
        notes = EXCLUDED.notes
  RETURNING c.id INTO v_id;

  -- A zone that appears twice would make the upsert touch one row twice, refuse it with a clear code
  SELECT array_agg((e ->> 'zone')::public.discomfort_zone) INTO v_zones FROM jsonb_array_elements(p_discomforts) AS e;
  IF coalesce(cardinality(v_zones), 0) <> (SELECT count(DISTINCT z) FROM unnest(coalesce(v_zones, '{}')) AS z) THEN
    RAISE EXCEPTION 'a zone can appear once' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.check_in_discomforts AS d (check_in_id, zone, intensity)
  SELECT v_id, (e ->> 'zone')::public.discomfort_zone, (e ->> 'intensity')::smallint
  FROM jsonb_array_elements(p_discomforts) AS e
  ON CONFLICT (check_in_id, zone) DO UPDATE SET intensity = EXCLUDED.intensity;

  DELETE FROM public.check_in_discomforts d
  WHERE d.check_in_id = v_id AND NOT (d.zone = ANY (coalesce(v_zones, '{}')));

  RETURN v_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.save_check_in(date, numeric, smallint, smallint, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_check_in(date, numeric, smallint, smallint, text, jsonb) TO authenticated;
--> statement-breakpoint

-- Rollback: DROP FUNCTION public.save_check_in(date, numeric, smallint, smallint, text, jsonb); DROP TABLE public.check_in_discomforts; DROP TABLE public.daily_check_ins; DROP TYPE public.discomfort_zone;
