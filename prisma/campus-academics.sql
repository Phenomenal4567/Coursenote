-- MELNEST Campus — Phase 3: Academic Structure, Anonymous Profiles, Pairing & Content Targeting
-- Non-destructive, idempotent PostgreSQL migration for Supabase.
-- Apply first among the campus-* migrations (after baseline schema.sql, functions.sql, share_reward.sql, homepage_alert.sql).
-- Official LASUSTECH academic structure verified directly from https://lasustech.edu.ng (5 colleges, 44 departments, 45 programmes).

begin;

-- ─── 1. ACADEMIC HIERARCHY TABLES ─────────────────────────────────────────────

create table if not exists public.campus_universities (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,63}$'),
  name text not null unique check (length(trim(name)) between 2 and 160),
  short_name text not null default '' check (length(trim(short_name)) <= 32),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.campus_universities
  add column if not exists short_name text not null default '',
  add column if not exists active boolean not null default true,
  add column if not exists created_at timestamptz not null default now();

create table if not exists public.campus_colleges (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,95}$'),
  university_id text not null references public.campus_universities(id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 160),
  code text not null default '' check (length(trim(code)) <= 24),
  created_at timestamptz not null default now(),
  unique (university_id, name),
  unique (university_id, id)
);

alter table public.campus_colleges
  add column if not exists code text not null default '',
  add column if not exists created_at timestamptz not null default now();

create table if not exists public.campus_departments (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,127}$'),
  college_id text not null references public.campus_colleges(id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 160),
  created_at timestamptz not null default now(),
  unique (college_id, name),
  unique (college_id, id)
);

alter table public.campus_departments
  add column if not exists created_at timestamptz not null default now();

create table if not exists public.campus_programmes (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,143}$'),
  department_id text not null references public.campus_departments(id) on delete restrict,
  name text not null check (length(trim(name)) between 2 and 160),
  degree text not null default 'B.Sc.' check (length(trim(degree)) <= 24),
  created_at timestamptz not null default now(),
  unique (department_id, name),
  unique (department_id, id)
);

alter table public.campus_programmes
  add column if not exists degree text not null default 'B.Sc.',
  add column if not exists created_at timestamptz not null default now();

create table if not exists public.campus_programme_levels (
  programme_id text not null references public.campus_programmes(id) on delete restrict,
  level text not null check (level ~ '^[1-9]00$'),
  primary key (programme_id, level)
);

create table if not exists public.campus_semesters (
  university_id text not null references public.campus_universities(id) on delete restrict,
  code text not null check (code ~ '^[A-Za-z0-9_-]{1,24}$'),
  name text not null check (length(trim(name)) between 2 and 80),
  sort_order smallint not null default 1 check (sort_order between 1 and 12),
  primary key (university_id, code),
  unique (university_id, name)
);

create table if not exists public.campus_academic_courses (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.campus_universities(id) on delete restrict,
  college_id text,
  department_id text,
  programme_id text,
  level text not null check (level ~ '^[1-9]00$'),
  semester_code text not null,
  code text not null check (length(trim(code)) between 2 and 32),
  title text not null check (length(trim(title)) between 2 and 180),
  created_at timestamptz not null default now(),
  foreign key (university_id, semester_code) references public.campus_semesters(university_id, code) on delete restrict,
  foreign key (college_id) references public.campus_colleges(id) on delete restrict,
  foreign key (department_id) references public.campus_departments(id) on delete restrict,
  foreign key (programme_id) references public.campus_programmes(id) on delete restrict,
  unique (university_id, code)
);

create index if not exists idx_campus_academic_courses_hierarchy
  on public.campus_academic_courses(university_id, college_id, department_id, programme_id, level, semester_code);

-- ─── 2. ANONYMOUS STUDENT PROFILES & CROSS-DEVICE PAIRING ────────────────────

create table if not exists public.campus_profiles (
  id text primary key check (id ~ '^[a-f0-9]{64}$'),
  university_id text not null,
  college_id text not null,
  department_id text not null,
  programme_id text not null,
  level text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (university_id, college_id) references public.campus_colleges(university_id, id) on delete restrict,
  foreign key (college_id, department_id) references public.campus_departments(college_id, id) on delete restrict,
  foreign key (department_id, programme_id) references public.campus_programmes(department_id, id) on delete restrict,
  foreign key (programme_id, level) references public.campus_programme_levels(programme_id, level) on delete restrict
);

create index if not exists campus_profiles_audience
  on public.campus_profiles(university_id, college_id, department_id, programme_id, level);

create table if not exists public.campus_pairing_codes (
  code_hash text primary key check (code_hash ~ '^[a-f0-9]{64}$'),
  source_device text not null check (source_device ~ '^[a-f0-9]{64}$'),
  university_id text not null,
  college_id text not null,
  department_id text not null,
  programme_id text not null,
  level text not null,
  expires_at timestamptz not null,
  redeemed_count integer not null default 0 check (redeemed_count >= 0),
  created_at timestamptz not null default now(),
  foreign key (university_id, college_id) references public.campus_colleges(university_id, id) on delete cascade,
  foreign key (college_id, department_id) references public.campus_departments(college_id, id) on delete cascade,
  foreign key (department_id, programme_id) references public.campus_programmes(department_id, id) on delete cascade,
  foreign key (programme_id, level) references public.campus_programme_levels(programme_id, level) on delete cascade
);

create index if not exists idx_campus_pairing_expires on public.campus_pairing_codes(expires_at);

-- ─── 3. REUSABLE MULTI-GROUP CONTENT TARGETING ON EXISTING MATERIALS ─────────

-- Add non-destructive targeting columns to existing `courses` table while preserving all 10+ live rows.
-- `audience` (single JSONB object) maintains compatibility with single-group queries;
-- `audiences` (JSONB array of groups) supports multi-group targeting across universities, colleges, departments, programmes, and levels.
alter table public.courses
  add column if not exists audience jsonb not null default '{"university_id":"lasustech"}'::jsonb,
  add column if not exists audiences jsonb not null default '[{"university_id":"lasustech"}]'::jsonb,
  add column if not exists academic_course_id uuid references public.campus_academic_courses(id) on delete set null;

create index if not exists idx_courses_audiences_gin on public.courses using gin (audiences);

-- Reusable targeting matcher: empty array `[]` or `[{}]` matches everyone (all universities);
-- otherwise at least one group in `groups` must be contained in `profile`.
create or replace function public.campus_matches_audiences(groups jsonb, profile jsonb)
returns boolean language sql immutable as $$
  select groups is null
    or groups = '[]'::jsonb
    or exists (
      select 1
      from jsonb_array_elements(groups) g
      where g = '{}'::jsonb or (profile is not null and profile @> g)
    )
$$;

-- ─── 4. ROW LEVEL SECURITY & PERMISSIONS ─────────────────────────────────────

do $$
declare relation text;
begin
  foreach relation in array array[
    'campus_universities',
    'campus_colleges',
    'campus_departments',
    'campus_programmes',
    'campus_programme_levels',
    'campus_semesters',
    'campus_academic_courses',
    'campus_profiles',
    'campus_pairing_codes'
  ] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated', relation);
    execute format('grant all on public.%I to service_role', relation);
  end loop;
end $$;

revoke all on function public.campus_matches_audiences(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.campus_matches_audiences(jsonb, jsonb) to service_role;

-- ─── 5. OFFICIAL VERIFIED LASUSTECH ACADEMIC SEED ────────────────────────────

insert into public.campus_universities(id, name, short_name, active)
values ('lasustech', 'Lagos State University of Science and Technology', 'LASUSTECH', true)
on conflict (id) do update set
  name = excluded.name,
  short_name = excluded.short_name;

insert into public.campus_semesters(university_id, code, name, sort_order) values
  ('lasustech', '1st', 'First Semester', 1),
  ('lasustech', '2nd', 'Second Semester', 2)
on conflict (university_id, code) do nothing;

insert into public.campus_colleges(id, university_id, name, code) values
  ('lasustech-coa',   'lasustech', 'College of Agriculture',                          'COA'),
  ('lasustech-cass',  'lasustech', 'College of Applied Social Sciences',              'CASS'),
  ('lasustech-cobas', 'lasustech', 'College of Basic Sciences',                       'COBAS'),
  ('lasustech-coet',  'lasustech', 'College of Engineering and Technology',           'COET'),
  ('lasustech-coedt', 'lasustech', 'College of Environmental Design and Technology',  'COEDT')
on conflict (id) do update set
  code = excluded.code,
  name = excluded.name;

create temporary table campus_catalogue_seed(
  college text,
  department text,
  programme text,
  degree text,
  last_supported_level integer
) on commit drop;

insert into campus_catalogue_seed values
  -- College of Agriculture (COA) — 5-year B.Agric. / B.Fisheries programmes (100L–500L)
  ('coa', 'Agricultural Economics and Farm Management',   'Agricultural Economics and Farm Management',   'B.Agric.', 500),
  ('coa', 'Agricultural Extension and Rural Development', 'Agricultural Extension and Rural Development', 'B.Agric.', 500),
  ('coa', 'Animal Production',                            'Animal Production',                            'B.Agric.', 500),
  ('coa', 'Crop Protection',                              'Crop Science',                                 'B.Agric.', 500),
  ('coa', 'Fisheries and Aquaculture',                    'Aquaculture and Fisheries Management',         'B.Sc.',    500),
  ('coa', 'Horticulture and Landscape Management',        'Horticulture and Landscape Management',        'B.Agric.', 500),

  -- College of Applied Social Sciences (CASS) — 4-year B.Sc. programmes (100L–400L)
  ('cass', 'Accounting',                         'Accounting',                         'B.Sc.', 400),
  ('cass', 'Banking and Finance',                'Banking and Finance',                'B.Sc.', 400),
  ('cass', 'Broadcasting',                       'Broadcasting',                       'B.Sc.', 400),
  ('cass', 'Business Administration',            'Business Administration',            'B.Sc.', 400),
  ('cass', 'Economics',                          'Economics',                          'B.Sc.', 400),
  ('cass', 'Hospitality and Tourism Management', 'Hospitality and Tourism Management', 'B.Sc.', 400),
  ('cass', 'Insurance and Actuarial Science',    'Actuarial Science',                  'B.Sc.', 400),
  ('cass', 'Insurance and Actuarial Science',    'Insurance',                          'B.Sc.', 400),
  ('cass', 'Journalism',                         'Journalism and Media Studies',       'B.Sc.', 400),
  ('cass', 'Marketing',                          'Marketing',                          'B.Sc.', 400),
  ('cass', 'Mass Communication',                 'Mass Communication',                 'B.Sc.', 400),
  ('cass', 'Office and Information Management',  'Office and Information Technology',  'B.Sc.', 400),
  ('cass', 'Public Relations',                   'Public Relations',                   'B.Sc.', 400),

  -- College of Basic Sciences (COBAS) — 4-year B.Sc. programmes (100L–400L)
  ('cobas', 'Biochemistry',             'Biochemistry',             'B.Sc.', 400),
  ('cobas', 'Botany',                   'Botany',                   'B.Sc.', 400),
  ('cobas', 'Chemistry',                'Chemistry',                'B.Sc.', 400),
  ('cobas', 'Computer Science',         'Computer Science',         'B.Sc.', 400),
  ('cobas', 'Cybersecurity',            'Cyber Security',           'B.Sc.', 400),
  ('cobas', 'Industrial Chemistry',     'Industrial Chemistry',     'B.Sc.', 400),
  ('cobas', 'Industrial Mathematics',   'Industrial Mathematics',   'B.Sc.', 400),
  ('cobas', 'Mathematics',              'Mathematics',              'B.Sc.', 400),
  ('cobas', 'Microbiology',             'Microbiology',             'B.Sc.', 400),
  ('cobas', 'Physics with Electronics', 'Physics with Electronics', 'B.Sc.', 400),
  ('cobas', 'Software Engineering',     'Software Engineering',     'B.Sc.', 400),
  ('cobas', 'Statistics',               'Statistics',               'B.Sc.', 400),
  ('cobas', 'Zoology',                  'Zoology',                  'B.Sc.', 400),

  -- College of Engineering and Technology (COET) — 5-year B.Eng. / B.Tech. programmes (100L–500L)
  ('coet', 'Agricultural and Biosystems Engineering', 'Agricultural and Biosystems Engineering', 'B.Eng.',  500),
  ('coet', 'Chemical Engineering',                    'Chemical Engineering',                    'B.Eng.',  500),
  ('coet', 'Civil and Construction Engineering',      'Civil and Construction Engineering',      'B.Eng.',  500),
  ('coet', 'Computer Engineering',                    'Computer Engineering',                    'B.Eng.',  500),
  ('coet', 'Electrical and Electronics Engineering',  'Electrical and Electronics Engineering',  'B.Eng.',  500),
  ('coet', 'Food Science and Technology',             'Food Science and Technology',             'B.Tech.', 500),
  ('coet', 'Mechanical Engineering',                  'Mechanical Engineering',                  'B.Eng.',  500),
  ('coet', 'Mechatronics Engineering',                'Mechatronics Engineering',                'B.Eng.',  500),

  -- College of Environmental Design and Technology (COEDT)
  ('coedt', 'Architecture',                    'Architecture',                    'B.Sc.', 400),
  ('coedt', 'Art and Industrial Design',       'Fine and Applied Arts',           'B.Sc.', 400),
  ('coedt', 'Building Technology',             'Building Technology',             'B.Sc.', 500),
  ('coedt', 'Estate Management and Valuation', 'Estate Management and Valuation', 'B.Sc.', 500),
  ('coedt', 'Quantity Surveying',              'Quantity Surveying',              'B.Sc.', 500),
  ('coedt', 'Urban and Regional Planning',     'Urban and Regional Planning',     'B.Sc.', 500);

alter table campus_catalogue_seed add column department_key text, add column programme_key text;
update campus_catalogue_seed set
  department_key = 'lasustech-' || college || '-' || trim(both '-' from regexp_replace(lower(department), '[^a-z0-9]+', '-', 'g')),
  programme_key  = 'lasustech-' || college || '-' || trim(both '-' from regexp_replace(lower(programme),  '[^a-z0-9]+', '-', 'g'));

insert into public.campus_departments(id, college_id, name)
select distinct department_key, 'lasustech-' || college, department
from campus_catalogue_seed
on conflict (id) do nothing;

insert into public.campus_programmes(id, department_id, name, degree)
select programme_key, department_key, programme, degree
from campus_catalogue_seed
on conflict (id) do update set degree = excluded.degree;

insert into public.campus_programme_levels(programme_id, level)
select programme_key, n::text
from campus_catalogue_seed
cross join lateral generate_series(100, last_supported_level, 100) n
on conflict (programme_id, level) do nothing;

-- Seed baseline LASUSTECH courses corresponding to existing live CourseNote materials & agenda items
insert into public.campus_academic_courses(university_id, college_id, level, semester_code, code, title) values
  ('lasustech', null,             '100', '2nd', 'GST 112', 'Nigerian People and Culture'),
  ('lasustech', 'lasustech-cobas','100', '2nd', 'CHM 102', 'General Chemistry II'),
  ('lasustech', 'lasustech-cobas','100', '2nd', 'MTH 102', 'Elementary Mathematics II (Calculus)'),
  ('lasustech', 'lasustech-cobas','100', '2nd', 'PHY 102', 'General Physics II'),
  ('lasustech', 'lasustech-cobas','100', '2nd', 'PHY 104', 'General Physics IV (Vibration, Waves & Optics)'),
  ('lasustech', 'lasustech-cobas','100', '2nd', 'STA 112', 'Probability I'),
  ('lasustech', 'lasustech-coet', '200', '1st', 'GET 205', 'Applied Electricity / General Engineering')
on conflict (university_id, code) do nothing;

commit;
