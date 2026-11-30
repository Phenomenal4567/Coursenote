-- Run after share_reward.sql in a test database. All fixture rows roll back.
BEGIN;
DO $$
<<reward_test>>
DECLARE
  session_key text := gen_random_uuid()::text;
  browser_key text := gen_random_uuid()::text;
  course uuid;
  result jsonb;
  first_expiry timestamptz;
BEGIN
  IF has_function_privilege('anon', 'public.download_access(text,text,boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.download_access(text,text,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'The reward function must be server-only';
  END IF;
  result := public.download_access(session_key, browser_key);
  IF result->>'expiresAt' IS NOT NULL OR (result->>'permanent')::boolean THEN
    RAISE EXCEPTION 'A status lookup granted access';
  END IF;

  first_expiry := (public.download_access(session_key, browser_key, true)->>'expiresAt')::timestamptz;
  IF first_expiry IS DISTINCT FROM (now() + interval '24 hours') THEN
    RAISE EXCEPTION 'Incorrect first reward duration';
  END IF;
  -- Give the row an older expiry to distinguish reuse from a freshly issued period.
  UPDATE public.status_share_rewards r SET expires_at = now() + interval '1 hour'
  WHERE r.browser_key = reward_test.browser_key;
  result := public.download_access(session_key, browser_key, true);
  IF (result->>'expiresAt')::timestamptz IS DISTINCT FROM now() + interval '1 hour' THEN
    RAISE EXCEPTION 'A repeat claim extended the reward';
  END IF;
  IF public.download_access(session_key, gen_random_uuid()::text)->>'expiresAt' IS NOT NULL THEN
    RAISE EXCEPTION 'Another browser inherited the temporary reward';
  END IF;

  UPDATE public.status_share_rewards r SET expires_at = now() WHERE r.browser_key = reward_test.browser_key;
  IF public.download_access(session_key, browser_key)->>'expiresAt' IS NOT NULL THEN
    RAISE EXCEPTION 'An expired reward still gives access';
  END IF;
  IF (public.download_access(session_key, browser_key, true)->>'expiresAt')::timestamptz IS DISTINCT FROM first_expiry THEN
    RAISE EXCEPTION 'A new claim after expiry should start a full period';
  END IF;

  INSERT INTO public.courses(title, course_code, level, semester, file_path)
  VALUES ('Reward test', 'TEST', '100', '1st', 'test.pdf') RETURNING id INTO course;
  INSERT INTO public.verified_downloads(session_id, file_id)
  SELECT session_key, course FROM generate_series(1, 5);
  result := public.download_access(session_key, NULL);
  IF (result->>'permanent')::boolean IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'An existing five-download unlock was lost';
  END IF;
END;
$$;
ROLLBACK;
