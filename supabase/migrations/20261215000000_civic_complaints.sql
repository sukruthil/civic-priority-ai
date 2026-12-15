create extension if not exists pgcrypto;

create sequence if not exists public.complaint_number_seq;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  role text not null default 'citizen' check (role in ('citizen', 'authority', 'owner')),
  department text,
  created_at timestamptz not null default now()
);

create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  complaint_id text not null unique default
    ('CP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.complaint_number_seq')::text, 6, '0')),
  citizen_id uuid not null references auth.users(id),
  citizen_name text,
  category text not null check (char_length(category) between 2 and 80),
  description text not null check (char_length(description) between 3 and 180),
  photo_path text not null,
  gps_latitude double precision check (gps_latitude between -90 and 90),
  gps_longitude double precision check (gps_longitude between -180 and 180),
  location_captured_at timestamptz,
  reported_address text not null check (char_length(reported_address) between 2 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  severity text not null default 'Medium' check (severity in ('Low', 'Medium', 'High', 'Critical')),
  priority_score integer not null default 40 check (priority_score between 0 and 100),
  priority_label text not null default 'Medium' check (priority_label in ('Low', 'Medium', 'High', 'Critical')),
  ai_priority_reasons text[] not null default '{}',
  status text not null default 'Submitted' check (status in (
    'Submitted', 'Under Verification', 'Verified', 'Assigned',
    'Work in Progress', 'Resolved', 'Reopened'
  )),
  department text,
  assigned_worker text,
  deadline date,
  location_verified boolean not null default false,
  resolution_details text check (resolution_details is null or char_length(resolution_details) <= 500),
  before_photo_path text,
  resolution_photo_path text,
  emergency boolean not null default false,
  anonymous boolean not null default false,
  duplicate_count integer not null default 1 check (duplicate_count >= 1),
  duplicate_of uuid references public.complaints(id) on delete set null,
  archived_at timestamptz,
  check (
    status not in ('Verified', 'Assigned', 'Work in Progress', 'Resolved')
    or location_verified
  ),
  check (
    status <> 'Resolved'
    or (
      location_verified
      and deadline is not null
      and nullif(trim(resolution_details), '') is not null
      and before_photo_path is not null
      and resolution_photo_path is not null
    )
  )
);

create table if not exists public.civic_notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  complaint_id uuid references public.complaints(id) on delete cascade,
  title text not null,
  message text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create table if not exists public.complaint_feedback (
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  citizen_id uuid not null references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  feedback text check (feedback is null or char_length(feedback) <= 500),
  created_at timestamptz not null default now(),
  primary key (complaint_id, citizen_id)
);

create table if not exists public.complaint_supports (
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  citizen_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (complaint_id, citizen_id)
);

create table if not exists public.complaint_events (
  id bigint generated always as identity primary key,
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  old_status text,
  new_status text not null,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists complaints_citizen_created_idx on public.complaints (citizen_id, created_at desc);
create index if not exists complaints_status_created_idx on public.complaints (status, created_at desc);
create index if not exists complaints_category_location_idx on public.complaints (category, reported_address);
create index if not exists complaint_events_complaint_created_idx on public.complaint_events (complaint_id, created_at);
create index if not exists civic_notifications_user_created_idx on public.civic_notifications (user_id, created_at desc);

create or replace function public.group_civic_duplicate()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  main_id uuid;
  group_count integer;
begin
  select id into main_id
  from public.complaints
  where category = new.category
    and lower(regexp_replace(trim(reported_address), '\s+', ' ', 'g')) =
        lower(regexp_replace(trim(new.reported_address), '\s+', ' ', 'g'))
    and status not in ('Resolved')
    and archived_at is null
    and duplicate_of is null
  order by created_at asc
  limit 1;
  if main_id is not null then
    update public.complaints
    set duplicate_count = duplicate_count + 1
    where id = main_id
    returning duplicate_count into group_count;
    new.duplicate_of := main_id;
    new.duplicate_count := group_count;
  end if;
  return new;
end;
$$;

drop trigger if exists group_civic_duplicate_before_insert on public.complaints;
create trigger group_civic_duplicate_before_insert
  before insert on public.complaints
  for each row execute procedure public.group_civic_duplicate();

create or replace function public.score_civic_complaint()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  score integer;
begin
  score := (case new.severity
    when 'Critical' then 55
    when 'High' then 45
    when 'Medium' then 28
    else 12
  end);
  score := score + (case
    when new.category in ('Water leakage', 'Drainage', 'Damaged streetlight', 'Public infrastructure') then 12
    else 8
  end);
  if new.emergency then score := score + 20; end if;
  score := least(100, score + least(greatest(new.duplicate_count - 1, 0) * 5, 15));
  new.priority_score := score;
  new.priority_label := case
    when score >= 80 then 'Critical'
    when score >= 60 then 'High'
    when score >= 40 then 'Medium'
    else 'Low'
  end;
  new.ai_priority_reasons := array[
    'Citizen-selected severity: ' || new.severity,
    'Category risk: ' || new.category,
    case when new.emergency then 'Emergency flag selected' else 'No emergency flag' end,
    'Citizen confirmations: ' || new.duplicate_count::text
  ];
  return new;
end;
$$;

create or replace function public.reopen_civic_complaint(target_complaint uuid, reopen_note text default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  update public.complaints
  set status = 'Reopened',
      resolution_details = left(coalesce(reopen_note, 'Citizen reports issue persists'), 500),
      updated_at = now()
  where id = target_complaint
    and citizen_id = auth.uid()
    and status = 'Resolved'
    and archived_at is null;
  if not found then
    raise exception 'Complaint cannot be reopened by this account';
  end if;
end;
$$;

create or replace function public.nearby_civic_complaints(
  center_latitude double precision,
  center_longitude double precision,
  radius_km double precision default 5
)
returns table (
  id uuid,
  complaint_id text,
  category text,
  status text,
  approximate_latitude double precision,
  approximate_longitude double precision,
  duplicate_count integer
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.id,
         c.complaint_id,
         c.category,
         c.status,
         round(c.gps_latitude::numeric, 2)::double precision,
         round(c.gps_longitude::numeric, 2)::double precision,
         c.duplicate_count
  from public.complaints c
  where auth.uid() is not null
    and exists (
      select 1 from public.profiles p
      where p.user_id = auth.uid() and p.role = 'citizen'
    )
    and center_latitude between -90 and 90
    and center_longitude between -180 and 180
    and radius_km between 0.1 and 20
    and c.archived_at is null
    and c.status <> 'Resolved'
    and c.citizen_id <> auth.uid()
    and c.duplicate_of is null
    and c.gps_latitude is not null
    and c.gps_longitude is not null
    and 6371 * acos(least(1, greatest(-1,
      sin(radians(center_latitude)) * sin(radians(c.gps_latitude))
      + cos(radians(center_latitude)) * cos(radians(c.gps_latitude))
      * cos(radians(c.gps_longitude - center_longitude))
    ))) <= radius_km
  order by c.created_at desc
  limit 100;
$$;

create or replace function public.support_civic_complaint(target_complaint uuid)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  total integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if not exists (
    select 1 from public.profiles
    where user_id = auth.uid() and role = 'citizen'
  ) then
    raise exception 'Citizen account required';
  end if;
  insert into public.complaint_supports (complaint_id, citizen_id)
  select c.id, auth.uid()
  from public.complaints c
  where c.id = target_complaint
    and c.citizen_id <> auth.uid()
    and c.status <> 'Resolved'
    and c.archived_at is null
  on conflict do nothing;
  if not found then
    raise exception 'Complaint is unavailable or already supported';
  end if;
  update public.complaints
  set duplicate_count = duplicate_count + 1,
      updated_at = now()
  where id = target_complaint
  returning duplicate_count into total;
  return total;
end;
$$;

drop trigger if exists score_civic_complaint_before_write on public.complaints;
create trigger score_civic_complaint_before_write
  before insert or update of severity, category, emergency, duplicate_count on public.complaints
  for each row execute procedure public.score_civic_complaint();

create or replace function public.is_civic_authority()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where user_id = auth.uid() and role in ('owner', 'authority')
  );
$$;

create or replace function public.is_civic_owner()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where user_id = auth.uid() and role = 'owner'
  );
$$;

create or replace function public.protect_civic_archive()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null
    and new.archived_at is distinct from old.archived_at
    and not public.is_civic_owner() then
    raise exception 'Only the platform owner can archive or restore complaints';
  end if;
  return new;
end;
$$;

drop trigger if exists protect_civic_archive_before_update on public.complaints;
create trigger protect_civic_archive_before_update
  before update of archived_at on public.complaints
  for each row execute procedure public.protect_civic_archive();

revoke all on function public.is_civic_authority() from public, anon;
revoke all on function public.is_civic_owner() from public, anon;
grant execute on function public.is_civic_authority() to authenticated;
grant execute on function public.is_civic_owner() to authenticated;
revoke all on function public.support_civic_complaint(uuid) from public, anon;
grant execute on function public.support_civic_complaint(uuid) to authenticated;
revoke all on function public.reopen_civic_complaint(uuid, text) from public, anon;
grant execute on function public.reopen_civic_complaint(uuid, text) to authenticated;
revoke all on function public.nearby_civic_complaints(double precision, double precision, double precision) from public, anon;
grant execute on function public.nearby_civic_complaints(double precision, double precision, double precision) to authenticated;

drop policy if exists "Citizens and owner read complaint feedback" on public.complaint_feedback;
create policy "Citizens and owner read complaint feedback" on public.complaint_feedback
  for select to authenticated
  using (
    citizen_id = auth.uid()
    or public.is_civic_owner()
  );
drop policy if exists "Citizen rates own resolved complaint" on public.complaint_feedback;
create policy "Citizen rates own resolved complaint" on public.complaint_feedback
  for insert to authenticated
  with check (
    citizen_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.user_id = auth.uid() and p.role = 'citizen'
    )
    and exists (
      select 1 from public.complaints c
      where c.id = complaint_feedback.complaint_id
        and c.citizen_id = auth.uid()
        and c.status = 'Resolved'
    )
  );
drop policy if exists "Citizen updates own complaint rating" on public.complaint_feedback;
create policy "Citizen updates own complaint rating" on public.complaint_feedback
  for update to authenticated
  using (citizen_id = auth.uid())
  with check (
    citizen_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.user_id = auth.uid() and p.role = 'citizen'
    )
    and exists (
      select 1 from public.complaints c
      where c.id = complaint_feedback.complaint_id
        and c.citizen_id = auth.uid()
        and c.status = 'Resolved'
    )
  );

drop policy if exists "Users read own civic notifications" on public.civic_notifications;
create policy "Users read own civic notifications" on public.civic_notifications
  for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "Users mark own civic notifications read" on public.civic_notifications;
create policy "Users mark own civic notifications read" on public.civic_notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
create or replace function public.create_civic_profile()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (user_id, full_name, phone)
  values (
    new.id,
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'phone', '')
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_civic_profile on auth.users;
create trigger on_auth_user_created_civic_profile
  after insert on auth.users
  for each row execute procedure public.create_civic_profile();

create or replace function public.record_complaint_status_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.complaint_events (complaint_id, actor_id, old_status, new_status, note)
    values (new.id, auth.uid(), null, new.status, 'Complaint submitted');
    insert into public.civic_notifications (user_id, complaint_id, title, message)
    values (new.citizen_id, new.id, 'Complaint submitted', new.complaint_id || ' was submitted successfully.');
    insert into public.civic_notifications (user_id, complaint_id, title, message)
    select p.user_id, new.id, 'New civic complaint', new.complaint_id || ' is ready for authority review.'
    from public.profiles p where p.role in ('owner', 'authority');
  elsif new.status is distinct from old.status then
    insert into public.complaint_events (complaint_id, actor_id, old_status, new_status, note)
    values (new.id, auth.uid(), old.status, new.status, new.resolution_details);
    insert into public.civic_notifications (user_id, complaint_id, title, message)
    values (new.citizen_id, new.id, 'Complaint status updated', new.complaint_id || ' is now ' || new.status || '.');
    insert into public.civic_notifications (user_id, complaint_id, title, message)
    select p.user_id, new.id, 'Complaint status updated', new.complaint_id || ' is now ' || new.status || '.'
    from public.profiles p where p.role in ('owner', 'authority') and p.user_id <> auth.uid();
  end if;
  return new;
end;
$$;

drop trigger if exists on_complaint_status_changed on public.complaints;
create trigger on_complaint_status_changed
  after insert or update on public.complaints
  for each row execute procedure public.record_complaint_status_event();

alter table public.profiles enable row level security;
alter table public.complaints enable row level security;
alter table public.complaint_events enable row level security;
alter table public.complaint_supports enable row level security;
alter table public.complaint_feedback enable row level security;
alter table public.civic_notifications enable row level security;

drop policy if exists "Profiles visible to self and owner" on public.profiles;
drop policy if exists "Profiles visible to self and authorities" on public.profiles;
create policy "Profiles visible to self and authorities" on public.profiles
  for select to authenticated
  using (user_id = auth.uid() or public.is_civic_authority());

drop policy if exists "Citizens and owner read complaint records" on public.complaints;
create policy "Citizens and owner read complaint records" on public.complaints
  for select to authenticated
  using (citizen_id = auth.uid() or public.is_civic_authority());

drop policy if exists "Citizens submit own complaints" on public.complaints;
create policy "Citizens submit own complaints" on public.complaints
  for insert to authenticated
  with check (
    citizen_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.user_id = auth.uid() and p.role = 'citizen'
    )
    and status = 'Submitted'
    and archived_at is null
    and location_verified = false
    and resolution_details is null
    and before_photo_path is null
    and resolution_photo_path is null
    and photo_path ~ (
      '^' || auth.uid()::text || '/' || id::text || '/issue\.(jpg|png|webp)$'
    )
  );

drop policy if exists "Authorities manage complaints" on public.complaints;
create policy "Authorities manage complaints" on public.complaints
  for update to authenticated
  using (public.is_civic_authority())
  with check (public.is_civic_authority());

drop policy if exists "Owner deletes complaints" on public.complaints;
create policy "Owner deletes complaints" on public.complaints
  for delete to authenticated
  using (public.is_civic_owner());

drop policy if exists "Complaint event history visible to owner and reporter" on public.complaint_events;
create policy "Complaint event history visible to owner and reporter" on public.complaint_events
  for select to authenticated
  using (
    public.is_civic_authority()
    or exists (
      select 1 from public.complaints c
      where c.id = complaint_events.complaint_id and c.citizen_id = auth.uid()
    )
  );

revoke all on public.profiles, public.complaints, public.complaint_events,
  public.complaint_supports, public.complaint_feedback, public.civic_notifications
  from public, anon, authenticated;
grant select, insert, update, delete on public.complaints to authenticated;
revoke select on public.profiles from authenticated;
grant select (user_id, full_name, role, department) on public.profiles to authenticated;
grant select on public.complaint_events to authenticated;
grant select, insert on public.complaint_feedback to authenticated;
grant update (complaint_id, citizen_id, rating, feedback) on public.complaint_feedback to authenticated;
grant select on public.civic_notifications to authenticated;
grant update (read_at) on public.civic_notifications to authenticated;
grant usage, select on sequence public.complaint_number_seq to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'complaint-photos',
  'complaint-photos',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "Complaint owner uploads photos" on storage.objects;
create policy "Complaint owner uploads photos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'complaint-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (storage.foldername(name))[2] ~
      '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and storage.filename(name) ~
      '^(issue|before|resolved)\.(jpg|png|webp)$'
    and (
      (public.is_civic_authority() and storage.filename(name) <> 'issue.jpg'
        and storage.filename(name) <> 'issue.png' and storage.filename(name) <> 'issue.webp')
      or (
        not public.is_civic_authority()
        and storage.filename(name) in ('issue.jpg', 'issue.png', 'issue.webp')
      )
    )
  );

drop policy if exists "Reporter and authority read complaint photos" on storage.objects;
create policy "Reporter and authority read complaint photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'complaint-photos'
    and (
      public.is_civic_authority()
      or exists (
        select 1 from public.complaints c
        where c.id::text = (storage.foldername(name))[2]
          and c.citizen_id = auth.uid()
      )
    )
  );

drop policy if exists "Uploaders delete unreferenced complaint photos" on storage.objects;
create policy "Uploaders delete unreferenced complaint photos" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'complaint-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not exists (
      select 1 from public.complaints c
      where c.photo_path = name
        or c.before_photo_path = name
        or c.resolution_photo_path = name
    )
  );

drop policy if exists "Owner deletes complaint photos" on storage.objects;
create policy "Owner deletes complaint photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'complaint-photos' and public.is_civic_owner());

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'complaints'
  ) then
    alter publication supabase_realtime add table public.complaints;
  end if;
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'civic_notifications'
  ) then
    alter publication supabase_realtime add table public.civic_notifications;
  end if;
end;
$$;
