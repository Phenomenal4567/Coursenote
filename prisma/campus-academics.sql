-- Apply first among the campus migrations. See docs/academic-catalogue.md for source reconciliation.
begin;
create table if not exists campus_universities (
  id text primary key, name text not null unique check (length(trim(name)) between 1 and 160)
);
create table if not exists campus_colleges (
  id text primary key, university_id text not null references campus_universities(id),
  name text not null check (length(trim(name)) between 1 and 160),
  unique(university_id, name), unique(university_id, id)
);
create table if not exists campus_departments (
  id text primary key, college_id text not null references campus_colleges(id),
  name text not null check (length(trim(name)) between 1 and 160),
  unique(college_id, name), unique(college_id, id)
);
create table if not exists campus_programmes (
  id text primary key, department_id text not null references campus_departments(id),
  name text not null check (length(trim(name)) between 1 and 160),
  unique(department_id, name), unique(department_id, id)
);
create table if not exists campus_programme_levels (
  programme_id text not null references campus_programmes(id),
  level text not null check (level ~ '^[1-9]00$'), primary key (programme_id, level)
);
create table if not exists campus_profiles (
  id text primary key,
  university_id text not null, college_id text not null, department_id text not null,
  programme_id text not null, level text not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (university_id,college_id) references campus_colleges(university_id,id),
  foreign key (college_id,department_id) references campus_departments(college_id,id),
  foreign key (department_id,programme_id) references campus_programmes(department_id,id),
  foreign key (programme_id,level) references campus_programme_levels(programme_id,level)
);
create index if not exists campus_profiles_audience on campus_profiles(university_id,college_id,department_id,programme_id,level);

do $$
declare relation text;
begin
  foreach relation in array array['campus_universities','campus_colleges','campus_departments','campus_programmes','campus_programme_levels','campus_profiles'] loop
    execute format('alter table public.%I enable row level security',relation);
    execute format('revoke all on public.%I from public, anon, authenticated',relation);
    execute format('grant all on public.%I to service_role',relation);
  end loop;
end $$;

insert into campus_universities(id,name) values ('lasustech','Lagos State University of Science and Technology') on conflict do nothing;
insert into campus_colleges(id,university_id,name) values
  ('lasustech-coa','lasustech','College of Agriculture'),
  ('lasustech-cass','lasustech','College of Applied Social Sciences'),
  ('lasustech-cobas','lasustech','College of Basic Sciences'),
  ('lasustech-coet','lasustech','College of Engineering and Technology'),
  ('lasustech-coedt','lasustech','College of Environmental Design and Technology')
on conflict do nothing;

-- Each row identifies a department and its taught programme independently.
-- Levels indicate supported selection values, not a claim about degree duration.
create temporary table campus_catalogue_seed(college text, department text, programme text, last_supported_level integer) on commit drop;
insert into campus_catalogue_seed values
  ('coa','Agricultural Economics and Farm Management','Agricultural Economics and Farm Management',400),
  ('coa','Agricultural Extension and Rural Development','Agricultural Extension and Rural Development',400),
  ('coa','Animal Production','Animal Production',400),
  ('coa','Crop Protection','Crop Science',400),
  ('coa','Fisheries and Aquaculture','Aquaculture and Fisheries Management',400),
  ('coa','Horticulture and Landscape Management','Horticulture and Landscape Management',400),
  ('cass','Accounting','Accounting',400),
  ('cass','Banking and Finance','Banking and Finance',400),
  ('cass','Broadcasting','Broadcasting',400),
  ('cass','Business Administration','Business Administration',400),
  ('cass','Economics','Economics',400),
  ('cass','Hospitality and Tourism Management','Hospitality and Tourism Management',400),
  ('cass','Insurance and Actuarial Science','Insurance',400),
  ('cass','Insurance and Actuarial Science','Actuarial Science',400),
  ('cass','Journalism','Journalism and Media Studies',400),
  ('cass','Marketing','Marketing',400),
  ('cass','Mass Communication','Mass Communication',400),
  ('cass','Office and Information Management','Office and Information Technology',400),
  ('cass','Public Relations','Public Relations',400),
  ('cobas','Biochemistry','Biochemistry',400),
  ('cobas','Botany','Botany',400),
  ('cobas','Chemistry','Chemistry',400),
  ('cobas','Computer Science','Computer Science',400),
  ('cobas','Cybersecurity','Cyber Security',400),
  ('cobas','Industrial Chemistry','Industrial Chemistry',400),
  ('cobas','Industrial Mathematics','Industrial Mathematics',400),
  ('cobas','Mathematics','Mathematics',400),
  ('cobas','Microbiology','Microbiology',400),
  ('cobas','Physics with Electronics','Physics with Electronics',400),
  ('cobas','Software Engineering','Software Engineering',400),
  ('cobas','Statistics','Statistics',400),
  ('cobas','Zoology','Zoology',400),
  ('coet','Agricultural and Biosystems Engineering','Agricultural and Biosystems Engineering',500),
  ('coet','Chemical Engineering','Chemical Engineering',500),
  ('coet','Civil and Construction Engineering','Civil and Construction Engineering',500),
  ('coet','Computer Engineering','Computer Engineering',500),
  ('coet','Electrical and Electronics Engineering','Electrical and Electronics Engineering',500),
  ('coet','Food Science and Technology','Food Science and Technology',500),
  ('coet','Mechanical Engineering','Mechanical Engineering',500),
  ('coet','Mechatronics Engineering','Mechatronics Engineering',500),
  ('coedt','Architecture','Architecture',400),
  ('coedt','Art and Industrial Design','Fine and Applied Arts',400),
  ('coedt','Building Technology','Building Technology',400),
  ('coedt','Estate Management and Valuation','Estate Management and Valuation',400),
  ('coedt','Quantity Surveying','Quantity Surveying',400),
  ('coedt','Urban and Regional Planning','Urban and Regional Planning',400);
alter table campus_catalogue_seed add column department_key text, add column programme_key text;
update campus_catalogue_seed set department_key = 'lasustech-' || college || '-' || trim(both '-' from regexp_replace(lower(department),'[^a-z0-9]+','-','g')),
  programme_key = 'lasustech-' || college || '-' || trim(both '-' from regexp_replace(lower(programme),'[^a-z0-9]+','-','g'));
insert into campus_departments(id,college_id,name)
select distinct department_key,'lasustech-' || college,department from campus_catalogue_seed on conflict do nothing;
insert into campus_programmes(id,department_id,name)
select programme_key,department_key,programme from campus_catalogue_seed on conflict do nothing;
insert into campus_programme_levels(programme_id,level)
select programme_key, n::text from campus_catalogue_seed cross join lateral generate_series(100,last_supported_level,100) n
on conflict do nothing;
commit;
