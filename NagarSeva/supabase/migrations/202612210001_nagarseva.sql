-- NagarSeva production schema for Supabase (Greater Noida)
-- Run once in Supabase SQL Editor. Review before applying to an existing project.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'NagarSeva Administrator',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function public.is_nagarseva_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_users
    where user_id = auth.uid() and is_active = true
  );
$$;

create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  reference_id text not null unique,
  tracking_token_hash text not null,
  category text not null check (category in (
    'Roads & potholes','Garbage & sanitation','Streetlights',
    'Drainage & sewer','Water supply','Accident / road hazard',
    'Damaged footpath','Other municipal issue'
  )),
  title text not null check (char_length(title) between 5 and 120),
  description text not null check (char_length(description) between 10 and 2000),
  urgency text not null default 'Normal' check (urgency in ('Normal','High','Urgent — immediate hazard')),
  locality text not null check (char_length(locality) between 2 and 160),
  landmark text,
  citizen_name text,
  contact text,
  latitude double precision check (latitude is null or latitude between -90 and 90),
  longitude double precision check (longitude is null or longitude between -180 and 180),
  photo_path text,
  status text not null default 'Submitted' check (status in ('Submitted','Under Review','In Progress','Resolved','Closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint photo_path_matches_complaint check (
    photo_path is null or photo_path like ('incoming/' || id::text || '/%')
  )
);

create index if not exists complaints_created_at_idx on public.complaints(created_at desc);
create index if not exists complaints_status_idx on public.complaints(status);
create index if not exists complaints_locality_idx on public.complaints using gin (to_tsvector('simple', locality));

create table if not exists public.complaint_updates (
  id bigint generated always as identity primary key,
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  status text not null check (status in ('Submitted','Under Review','In Progress','Resolved','Closed')),
  note text not null check (char_length(note) between 2 and 500),
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index if not exists complaint_updates_complaint_idx on public.complaint_updates(complaint_id, created_at desc);

alter table public.admin_users enable row level security;
alter table public.complaints enable row level security;
alter table public.complaint_updates enable row level security;

drop policy if exists "Admins can read admin roster" on public.admin_users;
create policy "Admins can read admin roster" on public.admin_users
for select to authenticated using (public.is_nagarseva_admin());

drop policy if exists "Admins can read complaints" on public.complaints;
create policy "Admins can read complaints" on public.complaints
for select to authenticated using (public.is_nagarseva_admin());

drop policy if exists "Admins can update complaints" on public.complaints;
create policy "Admins can update complaints" on public.complaints
for update to authenticated using (public.is_nagarseva_admin())
with check (public.is_nagarseva_admin());

drop policy if exists "Admins can read complaint updates" on public.complaint_updates;
create policy "Admins can read complaint updates" on public.complaint_updates
for select to authenticated using (public.is_nagarseva_admin());

drop policy if exists "Admins can add complaint updates" on public.complaint_updates;
create policy "Admins can add complaint updates" on public.complaint_updates
for insert to authenticated with check (
  public.is_nagarseva_admin() and updated_by = auth.uid()
);

-- No direct anonymous table SELECT/INSERT/UPDATE policies are created.
-- Citizens can only use the two limited SECURITY DEFINER RPC functions below.

create or replace function public.submit_complaint(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id uuid;
  v_ref text;
  v_token text;
  v_photo text;
  v_category text;
  v_title text;
  v_description text;
  v_urgency text;
  v_locality text;
begin
  v_id := (p_payload->>'id')::uuid;
  v_ref := p_payload->>'reference_id';
  v_token := p_payload->>'tracking_token';
  v_photo := nullif(p_payload->>'photo_path','');
  v_category := p_payload->>'category';
  v_title := trim(p_payload->>'title');
  v_description := trim(p_payload->>'description');
  v_urgency := coalesce(p_payload->>'urgency','Normal');
  v_locality := trim(p_payload->>'locality');

  if v_token is null or length(v_token) < 32 or length(v_token) > 128 then
    raise exception 'Invalid tracking token';
  end if;
  if v_ref !~ '^NGN-[0-9]{4}-[A-F0-9]{8}$' then raise exception 'Invalid reference'; end if;
  if v_category not in ('Roads & potholes','Garbage & sanitation','Streetlights','Drainage & sewer','Water supply','Accident / road hazard','Damaged footpath','Other municipal issue') then
    raise exception 'Invalid complaint category';
  end if;
  if length(v_title) not between 5 and 120 or length(v_description) not between 10 and 2000 then
    raise exception 'Please provide a valid title and description';
  end if;
  if length(v_locality) not between 2 and 160 then raise exception 'Please provide a valid Greater Noida locality'; end if;
  if v_urgency not in ('Normal','High','Urgent — immediate hazard') then raise exception 'Invalid urgency'; end if;
  if v_photo is not null and v_photo not like ('incoming/' || v_id::text || '/%') then raise exception 'Invalid photo path'; end if;

  insert into public.complaints(
    id, reference_id, tracking_token_hash, category, title, description,
    urgency, locality, landmark, citizen_name, contact, latitude, longitude, photo_path
  ) values (
    v_id, v_ref, encode(extensions.digest(v_token, 'sha256'),'hex'),
    v_category, v_title, v_description, v_urgency, v_locality,
    nullif(trim(p_payload->>'landmark'),''), nullif(trim(p_payload->>'citizen_name'),''),
    nullif(trim(p_payload->>'contact'),''), nullif(p_payload->>'latitude','')::double precision,
    nullif(p_payload->>'longitude','')::double precision, v_photo
  );
  insert into public.complaint_updates(complaint_id,status,note)
  values (v_id,'Submitted','Complaint received by NagarSeva.');
  return jsonb_build_object('id',v_id,'reference_id',v_ref,'status','Submitted');
end;
$$;

create or replace function public.track_complaint(p_reference_id text, p_tracking_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare v_result jsonb;
begin
  select jsonb_build_object(
    'reference_id',c.reference_id,'category',c.category,'title',c.title,
    'description',c.description,'locality',c.locality,'latitude',c.latitude,
    'longitude',c.longitude,'status',c.status,'created_at',c.created_at,
    'updated_at',c.updated_at,
    'history',coalesce((
      select jsonb_agg(jsonb_build_object('status',u.status,'note',u.note,'created_at',u.created_at) order by u.created_at desc)
      from public.complaint_updates u where u.complaint_id=c.id
    ),'[]'::jsonb)
  ) into v_result
  from public.complaints c
  where c.reference_id=p_reference_id
    and c.tracking_token_hash=encode(extensions.digest(p_tracking_token,'sha256'),'hex');
  return v_result;
end;
$$;

revoke all on function public.submit_complaint(jsonb) from public;
revoke all on function public.track_complaint(text,text) from public;
grant execute on function public.submit_complaint(jsonb) to anon, authenticated;
grant execute on function public.track_complaint(text,text) to anon, authenticated;


create or replace function public.admin_update_complaint(p_complaint_id uuid, p_status text, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_nagarseva_admin() then
    raise exception 'Administrator access required';
  end if;
  if p_status not in ('Submitted','Under Review','In Progress','Resolved','Closed') then
    raise exception 'Invalid complaint status';
  end if;
  if length(trim(p_note)) not between 2 and 500 then
    raise exception 'Please provide an action note';
  end if;
  update public.complaints
  set status=p_status, updated_at=now()
  where id=p_complaint_id;
  if not found then raise exception 'Complaint not found'; end if;
  insert into public.complaint_updates(complaint_id,status,note,updated_by)
  values (p_complaint_id,p_status,trim(p_note),auth.uid());
end;
$$;
revoke all on function public.admin_update_complaint(uuid,text,text) from public;
grant execute on function public.admin_update_complaint(uuid,text,text) to authenticated;

-- Private evidence bucket. Set a 1.5 MB file limit and MIME allow-list.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('complaint-evidence','complaint-evidence',false,1572864,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false,file_size_limit=1572864,allowed_mime_types=array['image/jpeg','image/png','image/webp'];

drop policy if exists "Public can upload complaint evidence" on storage.objects;
create policy "Public can upload complaint evidence" on storage.objects
for insert to anon, authenticated
with check (
  bucket_id='complaint-evidence'
  and (storage.foldername(name))[1]='incoming'
  and array_length(storage.foldername(name),1)=2
);

drop policy if exists "Admins can view complaint evidence" on storage.objects;
create policy "Admins can view complaint evidence" on storage.objects
for select to authenticated
using (bucket_id='complaint-evidence' and public.is_nagarseva_admin());

-- Admin account provisioning is deliberately manual:
-- 1) Create the staff user in Supabase Authentication > Users.
-- 2) Copy that user's UUID and run:
-- insert into public.admin_users(user_id,display_name) values ('AUTH-USER-UUID','Greater Noida Staff');
