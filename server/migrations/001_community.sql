-- مجتمع ردّة: schema, roles and row-level security.
-- Runs on any Postgres ≥ 15 (Supabase, PGlite, Neon, …). Idempotent where practical; the runner
-- records applied files in radda.migrations.
--
-- Security model
-- * Tables live in schema `radda`, which is NOT exposed through Supabase's REST API: anon and
--   authenticated get no grants at all. Only the server functions connect.
-- * The server connects as the database owner but runs every request inside a transaction with
--   `SET LOCAL ROLE radda_api` and two settings it has verified itself:
--     radda.guest  = id of the guest session from the HttpOnly cookie (or '')
--     radda.admin  = id of a verified administrator session (or '')
--   Row-level security below is therefore the authority on who may read or change what.

-- gen_random_uuid() is built into Postgres 13+.
create extension if not exists pg_trgm;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'radda_api') then
    create role radda_api nologin;
  end if;
end $$;
-- The connecting (owner) role must be allowed to switch into radda_api.
do $$ begin
  execute format('grant radda_api to %I', current_user);
exception when others then null;
end $$;

create schema if not exists radda;
revoke all on schema radda from public;
grant usage on schema radda to radda_api;

-- Verified identity of the current request (set by the server, never by the client).
create or replace function radda.guest() returns uuid language sql stable as $$
  select nullif(current_setting('radda.guest', true), '')::uuid
$$;
create or replace function radda.is_admin() returns boolean language sql stable as $$
  select coalesce(nullif(current_setting('radda.admin', true), ''), '') <> ''
$$;

-- ───────────────────────── identities ─────────────────────────
create table if not exists radda.guests (
  id uuid primary key default gen_random_uuid(),
  token_hash bytea not null unique,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table if not exists radda.admins (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  password_hash text not null,
  disabled boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists radda.admin_sessions (
  token_hash bytea primary key,
  admin_id uuid not null references radda.admins(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- ───────────────────────── posts ─────────────────────────
create table if not exists radda.posts (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique check (public_id ~ '^[1-9A-HJ-NP-Za-km-z]{10,16}$'),
  owner_guest uuid references radda.guests(id) on delete set null,
  status text not null check (status in ('pending', 'published', 'hidden', 'removed', 'unpublished')),
  title text not null check (char_length(title) between 1 and 60),
  category text not null check (category in ('funny', 'reactions', 'gaming', 'animals', 'celebration')),
  tags text[] not null default '{}' check (cardinality(tags) <= 5),
  search_norm text not null default '',
  duration_ms integer not null check (duration_ms between 100 and 10500),
  has_sound boolean not null,
  files jsonb not null,
  bytes integer not null default 0 check (bytes >= 0),
  captions jsonb,
  rep_version integer not null default 1,
  parent_id uuid references radda.posts(id) on delete set null,
  featured_at timestamptz,
  likes integer not null default 0,
  uses integer not null default 0,
  trend_score real not null default 0,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  status_changed_at timestamptz not null default now(),
  -- Recovery code: only a scrypt verifier is stored (never the code), with an attempt counter.
  recovery_salt text,
  recovery_verifier text,
  recovery_failures integer not null default 0,
  recovery_window timestamptz
);
create index if not exists posts_new on radda.posts (published_at desc, id desc) where status = 'published';
create index if not exists posts_used on radda.posts (uses desc, id desc) where status = 'published';
create index if not exists posts_trend on radda.posts (trend_score desc, id desc) where status = 'published';
create index if not exists posts_featured on radda.posts (featured_at desc) where status = 'published' and featured_at is not null;
create index if not exists posts_owner on radda.posts (owner_guest);
create index if not exists posts_parent on radda.posts (parent_id);
create index if not exists posts_status on radda.posts (status, status_changed_at);
create index if not exists posts_search on radda.posts using gin (search_norm gin_trgm_ops);

-- ───────────────────────── uploads (publication in progress) ─────────────────────────
create table if not exists radda.uploads (
  id uuid primary key default gen_random_uuid(),
  guest_id uuid not null references radda.guests(id) on delete cascade,
  client_key text not null check (char_length(client_key) between 16 and 64),
  status text not null default 'open' check (status in ('open', 'published', 'cancelled')),
  meta jsonb not null,
  expected jsonb not null,
  received jsonb not null default '{}',
  post_id uuid references radda.posts(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (guest_id, client_key)
);
create index if not exists uploads_age on radda.uploads (status, created_at);

-- ───────────────────────── engagement ─────────────────────────
create table if not exists radda.likes (
  post_id uuid not null references radda.posts(id) on delete cascade,
  guest_id uuid not null references radda.guests(id) on delete cascade,
  actor text not null,
  created_at timestamptz not null default now(),
  primary key (post_id, guest_id)
);
create index if not exists likes_recent on radda.likes (post_id, created_at);

-- A use = a completed action (prepared download or successful import into the editor), counted
-- once per actor, kind and day. Impressions are never recorded.
create table if not exists radda.uses (
  post_id uuid not null references radda.posts(id) on delete cascade,
  actor text not null,
  kind text not null check (kind in ('download', 'remix', 'share')),
  day date not null default current_date,
  created_at timestamptz not null default now(),
  primary key (post_id, actor, kind, day)
);
create index if not exists uses_recent on radda.uses (post_id, created_at);

-- ───────────────────────── moderation ─────────────────────────
create table if not exists radda.reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references radda.posts(id) on delete set null,
  public_id text not null,
  reason text not null check (reason in ('privacy', 'harassment', 'harmful', 'spam', 'rights', 'owner-request', 'other')),
  details text not null default '' check (char_length(details) <= 1000),
  actor text not null,
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references radda.admins(id) on delete set null
);
create index if not exists reports_open on radda.reports (status, created_at);

create table if not exists radda.audit (
  id bigint generated always as identity primary key,
  admin_id uuid references radda.admins(id) on delete set null,
  action text not null,
  post_public_id text,
  report_id uuid,
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);

create table if not exists radda.settings (
  key text primary key check (key in ('uploads_paused', 'review_required')),
  value boolean not null
);
insert into radda.settings values ('uploads_paused', false), ('review_required', false) on conflict do nothing;

-- Fixed-window counters for server-side limits (keys are hashed; rows older than 2 days are purged).
create table if not exists radda.rate (
  key text not null,
  at timestamptz not null default now()
);
create index if not exists rate_key on radda.rate (key, at);

-- ───────────────────────── counters ─────────────────────────
create or replace function radda.recount(p uuid) returns void language sql security definer set search_path = radda as $$
  update radda.posts set
    likes = (select count(*) from radda.likes where post_id = p),
    uses = (select count(*) from radda.uses where post_id = p),
    -- Trending: distinct recent actors in the last 7 days, uses weigh more than likes, decayed by age.
    trend_score = (
      (select count(distinct actor) from radda.likes where post_id = p and created_at > now() - interval '7 days')
      + 2 * (select count(distinct actor) from radda.uses where post_id = p and created_at > now() - interval '7 days')
    ) / (1 + extract(epoch from (now() - coalesce(published_at, created_at))) / 86400 / 7)
  where id = p
$$;

-- Totals for quotas (row-level security would otherwise hide most rows from radda_api).
create or replace function radda.storage_used() returns bigint language sql stable security definer set search_path = radda as $$
  select coalesce(sum(bytes), 0)::bigint from radda.posts where status <> 'removed'
$$;
create or replace function radda.published_since(since interval) returns integer language sql stable security definer set search_path = radda as $$
  select count(*)::int from radda.posts where created_at > now() - since
$$;

-- ───────────────────────── session lookups (server only) ─────────────────────────
create or replace function radda.guest_by_token(h bytea) returns uuid language sql security definer set search_path = radda as $$
  update radda.guests set last_seen_at = now() where token_hash = h returning id
$$;
create or replace function radda.new_guest(h bytea) returns uuid language sql security definer set search_path = radda as $$
  insert into radda.guests (token_hash) values (h) returning id
$$;
create or replace function radda.admin_by_session(h bytea) returns uuid language sql security definer set search_path = radda as $$
  select s.admin_id from radda.admin_sessions s join radda.admins a on a.id = s.admin_id
  where s.token_hash = h and s.expires_at > now() and not a.disabled
$$;
create or replace function radda.admin_credentials(u text) returns table (id uuid, password_hash text) language sql security definer set search_path = radda as $$
  select id, password_hash from radda.admins where username = lower(u) and not disabled
$$;
create or replace function radda.admin_session_start(a uuid, h bytea, ttl interval) returns void language sql security definer set search_path = radda as $$
  insert into radda.admin_sessions (token_hash, admin_id, expires_at) values (h, a, now() + ttl);
  delete from radda.admin_sessions where expires_at < now();
$$;
create or replace function radda.admin_session_end(h bytea) returns void language sql security definer set search_path = radda as $$
  delete from radda.admin_sessions where token_hash = h
$$;

-- Recovery: the server reads salt/verifier through this function only, and every failure is
-- counted (at most 10 tries per post per day).
create or replace function radda.recovery_material(pid text) returns table (id uuid, salt text, verifier text, blocked boolean) language sql security definer set search_path = radda as $$
  select id, recovery_salt, recovery_verifier,
         recovery_window is not null and recovery_window > now() - interval '1 day' and recovery_failures >= 10
  from radda.posts where public_id = pid and status <> 'removed'
$$;
create or replace function radda.recovery_failed(p uuid) returns void language sql security definer set search_path = radda as $$
  update radda.posts set
    recovery_failures = case when recovery_window is null or recovery_window < now() - interval '1 day' then 1 else recovery_failures + 1 end,
    recovery_window = case when recovery_window is null or recovery_window < now() - interval '1 day' then now() else recovery_window end
  where id = p
$$;
-- A new recovery code for a post the current guest owns (the old one stops working).
create or replace function radda.recovery_set(p text, salt text, verifier text) returns boolean language sql security definer set search_path = radda as $$
  update radda.posts set recovery_salt = salt, recovery_verifier = verifier, recovery_failures = 0, recovery_window = null
  where public_id = p and owner_guest = radda.guest() and owner_guest is not null and status <> 'removed'
  returning true
$$;

-- Moderator names for the audit trail, only to moderators.
create or replace function radda.admin_name(a uuid) returns text language sql stable security definer set search_path = radda as $$
  select username from radda.admins where id = a and radda.is_admin()
$$;

-- Only moderators may change a post's files, captions or featuring; owners only its status.
create or replace function radda.guard_post_update() returns trigger language plpgsql as $$
begin
  if not radda.is_admin() and (new.files is distinct from old.files or new.captions is distinct from old.captions
      or new.featured_at is distinct from old.featured_at) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists posts_guard on radda.posts;
create trigger posts_guard before update on radda.posts for each row
  when (current_user = 'radda_api') execute function radda.guard_post_update();

create or replace function radda.recovery_claim(p uuid, g uuid) returns void language sql security definer set search_path = radda as $$
  update radda.posts set owner_guest = g, recovery_failures = 0, recovery_window = null where id = p
$$;

-- ───────────────────────── privileges + row-level security ─────────────────────────
grant select, insert, update, delete on radda.uploads, radda.likes to radda_api;
-- Posts: column-level grants (a table-level grant would also expose the recovery columns).
grant select (id, public_id, owner_guest, status, title, category, tags, search_norm, duration_ms, has_sound, files, bytes, captions,
              rep_version, parent_id, featured_at, likes, uses, trend_score, created_at, published_at, status_changed_at) on radda.posts to radda_api;
grant insert (public_id, owner_guest, status, title, category, tags, search_norm, duration_ms, has_sound, files, bytes, captions,
              rep_version, parent_id, published_at, recovery_salt, recovery_verifier) on radda.posts to radda_api;
grant update (status, status_changed_at, published_at, featured_at, files, captions) on radda.posts to radda_api;
grant delete on radda.posts to radda_api;
grant select, insert on radda.uses, radda.rate to radda_api;
grant delete on radda.rate to radda_api;
grant select, insert, update on radda.reports to radda_api;
grant select, insert on radda.audit to radda_api;
grant select, update on radda.settings to radda_api;
grant execute on all functions in schema radda to radda_api;
revoke execute on all functions in schema radda from public;
grant execute on all functions in schema radda to radda_api;

alter table radda.guests enable row level security;
alter table radda.admins enable row level security;
alter table radda.admin_sessions enable row level security;
alter table radda.posts enable row level security;
alter table radda.uploads enable row level security;
alter table radda.likes enable row level security;
alter table radda.uses enable row level security;
alter table radda.reports enable row level security;
alter table radda.audit enable row level security;
alter table radda.settings enable row level security;
alter table radda.rate enable row level security;

drop policy if exists posts_read on radda.posts;
create policy posts_read on radda.posts for select to radda_api
  using (status = 'published' or owner_guest = radda.guest() or radda.is_admin());
drop policy if exists posts_create on radda.posts;
create policy posts_create on radda.posts for insert to radda_api
  with check (owner_guest = radda.guest() and status in ('published', 'pending'));
drop policy if exists posts_change on radda.posts;
create policy posts_change on radda.posts for update to radda_api
  -- Owners can only move between published / pending / unpublished: a post hidden or removed by a
  -- moderator stays that way (they can still delete it).
  using ((owner_guest = radda.guest() and status in ('published', 'pending', 'unpublished')) or radda.is_admin())
  with check ((owner_guest = radda.guest() and status in ('published', 'pending', 'unpublished')) or radda.is_admin());
drop policy if exists posts_delete on radda.posts;
create policy posts_delete on radda.posts for delete to radda_api
  using (owner_guest = radda.guest() or radda.is_admin());

drop policy if exists uploads_own on radda.uploads;
create policy uploads_own on radda.uploads for all to radda_api
  using (guest_id = radda.guest()) with check (guest_id = radda.guest());

drop policy if exists likes_own on radda.likes;
create policy likes_own on radda.likes for all to radda_api
  using (guest_id = radda.guest()) with check (guest_id = radda.guest());

drop policy if exists uses_add on radda.uses;
create policy uses_add on radda.uses for insert to radda_api with check (true);
drop policy if exists uses_admin on radda.uses;
create policy uses_admin on radda.uses for select to radda_api using (radda.is_admin());

drop policy if exists reports_add on radda.reports;
create policy reports_add on radda.reports for insert to radda_api with check (status = 'open');
drop policy if exists reports_admin on radda.reports;
create policy reports_admin on radda.reports for select to radda_api using (radda.is_admin());
drop policy if exists reports_resolve on radda.reports;
create policy reports_resolve on radda.reports for update to radda_api using (radda.is_admin()) with check (radda.is_admin());

drop policy if exists audit_admin on radda.audit;
create policy audit_admin on radda.audit for select to radda_api using (radda.is_admin());
drop policy if exists audit_write on radda.audit;
create policy audit_write on radda.audit for insert to radda_api with check (radda.is_admin());

drop policy if exists settings_read on radda.settings;
create policy settings_read on radda.settings for select to radda_api using (true);
drop policy if exists settings_write on radda.settings;
create policy settings_write on radda.settings for update to radda_api using (radda.is_admin()) with check (radda.is_admin());

drop policy if exists rate_all on radda.rate;
create policy rate_all on radda.rate for all to radda_api using (true) with check (true);
-- guests, admins, admin_sessions: no policies → unreadable by radda_api (functions above only).
