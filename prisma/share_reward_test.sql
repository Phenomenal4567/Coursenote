-- Run after share_reward.sql in a test database. All fixtures roll back.
BEGIN;
DO $$
DECLARE
  browser text := gen_random_uuid()::text;
  course uuid;
  result jsonb;
  expiry timestamptz;
BEGIN
  IF has_function_privilege('anon', 'public.status_share_access(text,text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.status_share_access(text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Only the server may record sharing progress';
  END IF;

  INSERT INTO public.courses(title, course_code, level, semester, file_path)
  VALUES ('Reward test', 'TEST', '100', '1st', 'test.pdf') RETURNING id INTO course;
  INSERT INTO public.verified_downloads(session_id, file_id)
  SELECT browser, course FROM generate_series(1, 6);
  INSERT INTO public.status_share_rewards(browser_key, expires_at)
  VALUES (browser, now() + interval '3 hours');
  result := public.status_share_access(browser, 'status');
  IF result->>'expiresAt' IS NOT NULL OR result->>'step' IS DISTINCT FROM 'copy' THEN
    RAISE EXCEPTION 'An old reward or download count still grants access';
  END IF;
  PERFORM public.status_share_access(browser, 'returned');
  IF public.status_share_access(browser, 'claim')->>'expiresAt' IS NOT NULL THEN
    RAISE EXCEPTION 'A claim succeeded before copying';
  END IF;

  result := public.status_share_access(browser, 'copied');
  IF result->>'step' IS DISTINCT FROM 'leave' OR result->>'expiresAt' IS NOT NULL
     OR public.status_share_access(browser, 'claim')->>'expiresAt' IS NOT NULL THEN
    RAISE EXCEPTION 'Copying alone opened downloads';
  END IF;
  result := public.status_share_access(browser, 'returned');
  IF result->>'step' IS DISTINCT FROM 'confirm' OR result->>'expiresAt' IS NOT NULL THEN
    RAISE EXCEPTION 'Returning should only enable confirmation';
  END IF;
  IF public.status_share_access(gen_random_uuid()::text, 'claim')->>'expiresAt' IS NOT NULL THEN
    RAISE EXCEPTION 'Another browser inherited the reward';
  END IF;
  expiry := (public.status_share_access(browser, 'claim')->>'expiresAt')::timestamptz;
  IF expiry IS DISTINCT FROM now() + interval '24 hours' THEN
    RAISE EXCEPTION 'Incorrect reward duration';
  END IF;

  UPDATE public.status_share_rewards SET expires_at = now() + interval '1 hour' WHERE browser_key = browser;
  PERFORM public.status_share_access(browser, 'copied');
  PERFORM public.status_share_access(browser, 'returned');
  IF (public.status_share_access(browser, 'claim')->>'expiresAt')::timestamptz IS DISTINCT FROM now() + interval '1 hour' THEN
    RAISE EXCEPTION 'A repeat claim extended the reward';
  END IF;

  UPDATE public.status_share_rewards SET copied_at = now() - interval '2 days',
    returned_at = now() - interval '2 days', expires_at = now() - interval '1 day'
  WHERE browser_key = browser;
  IF public.status_share_access(browser, 'claim')->>'expiresAt' IS NOT NULL THEN
    RAISE EXCEPTION 'Old progress could be reused after expiry';
  END IF;
  PERFORM public.status_share_access(browser, 'copied');
  PERFORM public.status_share_access(browser, 'returned');
  IF public.status_share_access(browser, 'claim')->>'expiresAt' IS NULL THEN
    RAISE EXCEPTION 'Fresh progress could not earn a new reward after expiry';
  END IF;
END;
$$;
ROLLBACK;
