-- Family study shelf: guides, who has which, and saved answers.
--
-- Lives in the same Supabase project as Bank of Dad without changing it:
--   * every table and function here starts with shelf_
--   * it reads Bank of Dad's members and kids, and checks PINs with its check_kid_pin
--   * it never signs a kid in to the bank, so no account opens and no interest starts
--
-- Who can do what:
--   parent  adds and removes guides, chooses each kid's books, reads any guide,
--           and sees how far each kid has got, but not what they wrote.
--   device  (the kids' shared login) can only use the shelf_kid_ functions, which
--           need that kid's PIN and only return books in that kid's section.
--           The same goes for asking for a book: a kid sees only their own requests.
--   Nobody can read the answers table directly, and parents can't see each other's.
--
-- Run once in the SQL Editor, after Bank of Dad's tables exist.
-- Running it again changes nothing: it stops at "already exists".

begin;

create table public.shelf_guides (
  family_id uuid not null references public.families (id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9-]{1,80}$'),
  title text not null check (length(title) between 1 and 200),
  subtitle text check (length(subtitle) <= 500),
  author text check (length(author) <= 200),
  sessions int not null check (sessions between 1 and 200),
  audience text not null default 'adults' check (audience in ('kids', 'teens', 'adults')),
  couple boolean not null default false,
  cover jsonb not null default '{}' check (pg_column_size(cover) < 60000),
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array'),
  html text not null check (length(html) between 1 and 8500000),
  updated_at timestamptz not null default now(),
  primary key (family_id, slug)
);

create table public.shelf_access (
  kid_id uuid not null references public.kids (id) on delete cascade,
  slug text not null,
  family_id uuid not null,
  added_at timestamptz not null default now(),
  primary key (kid_id, slug),
  foreign key (family_id, slug) references public.shelf_guides (family_id, slug) on delete cascade
);
create index shelf_access_guide_idx on public.shelf_access (family_id, slug);

-- One row per reader and guide. Not tied to shelf_guides on purpose: answers
-- outlive a guide that is removed, and are there if it comes back.
create table public.shelf_progress (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  kid_id uuid references public.kids (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  slug text not null,
  -- path -> [time, value], or [time] for an answer that was removed. See progress.js.
  doc jsonb not null default '{}' check (jsonb_typeof(doc) = 'object' and pg_column_size(doc) < 2000000),
  opened_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(kid_id, user_id) = 1),
  unique (kid_id, slug),
  unique (user_id, slug)
);

-- Books someone would like a guide to. Asked by a kid or a parent; answered by a parent.
create table public.shelf_requests (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.families (id) on delete cascade,
  kid_id uuid references public.kids (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  title text not null check (length(trim(title)) between 1 and 150),
  author text not null default '' check (length(author) <= 150),
  why text not null default '' check (length(why) <= 500),
  status text not null default 'asked' check (status in ('asked', 'making', 'shelf', 'no')),
  slug text check (slug ~ '^[a-z0-9-]{1,80}$'), -- the guide that answered it
  created_at timestamptz not null default now(),
  check (num_nonnulls(kid_id, user_id) = 1)
);
create index shelf_requests_family_idx on public.shelf_requests (family_id, created_at);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- My family, if I'm a parent; nothing for the kids' shared login.
create function public.shelf_parent_family() returns uuid
language sql stable security definer set search_path = '' as $$
  select family_id from public.members where user_id = auth.uid() and role = 'parent'
$$;

create function public.shelf_need_parent() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare fam uuid := public.shelf_parent_family();
begin
  if fam is null then raise exception 'Only parents can do this.' using errcode = 'insufficient_privilege'; end if;
  return fam;
end $$;

-- Every guide marks a finished session as /<store>/done/<session> = true.
create function public.shelf_done(p_doc jsonb) returns int
language sql immutable set search_path = '' as $$
  select count(*)::int from jsonb_each(p_doc) where key ~ '^/[^/]+/done/[^/]+$' and value -> 1 = 'true'::jsonb
$$;

-- Newest wins, answer by answer: the same rule as merge() in progress.js.
create function public.shelf_merge(p_doc jsonb, p_patch jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_patch) is distinct from 'object' or exists (
    select 1 from jsonb_each(p_patch) where key !~ '^/' or jsonb_typeof(value) <> 'array'
      or coalesce(jsonb_typeof(value -> 0), '') <> 'number' or jsonb_array_length(value) > 2
  ) then raise exception 'These answers aren''t in the right form.' using errcode = 'check_violation'; end if;
  return p_doc || coalesce((
    select jsonb_object_agg(key, value) from jsonb_each(p_patch)
    where not p_doc ? key or (value ->> 0)::numeric >= (p_doc -> key ->> 0)::numeric), '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- Parents
-- ---------------------------------------------------------------------------

create function public.shelf_open(p_slug text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare fam uuid := public.shelf_need_parent(); page text; answers jsonb;
begin
  select html into page from public.shelf_guides where family_id = fam and slug = p_slug;
  if page is null then raise exception 'This guide isn''t on the shelf any more.' using errcode = 'no_data_found'; end if;
  insert into public.shelf_progress (family_id, user_id, slug) values (fam, auth.uid(), p_slug)
    on conflict (user_id, slug) do update set opened_at = now() returning doc into answers;
  return jsonb_build_object('html', page, 'doc', answers);
end $$;

create function public.shelf_save(p_slug text, p_patch jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare fam uuid := public.shelf_need_parent(); row_id uuid;
begin
  -- Locks the row first, so two devices saving at once both count.
  select id into row_id from public.shelf_progress where user_id = auth.uid() and slug = p_slug for update;
  if row_id is null then raise exception 'Open this guide before saving to it.' using errcode = 'no_data_found'; end if;
  update public.shelf_progress set doc = public.shelf_merge(doc, p_patch), updated_at = now() where id = row_id;
end $$;

-- {slug: {done, opened}} for me.
create function public.shelf_my_progress() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.shelf_need_parent();
  return coalesce((select jsonb_object_agg(slug, jsonb_build_object('done', public.shelf_done(doc), 'opened', opened_at))
    from public.shelf_progress where user_id = auth.uid()), '{}'::jsonb);
end $$;

-- {kid: {slug: {done, opened}}} for my kids. Counts and dates only, never answers.
create function public.shelf_kid_progress() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare fam uuid := public.shelf_need_parent();
begin
  return coalesce((select jsonb_object_agg(kid_id, books) from (
    select p.kid_id, jsonb_object_agg(p.slug, jsonb_build_object('done', public.shelf_done(p.doc), 'opened', p.opened_at)) as books
    from public.shelf_progress p where p.family_id = fam and p.kid_id is not null group by p.kid_id) k), '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- Kids: every call carries the PIN. A wrong PIN is returned, not raised, so
-- Bank of Dad's count of wrong tries is kept (five lock the kid for a minute).
-- ---------------------------------------------------------------------------

create function public.shelf_kid_books(p_kid uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result text := public.check_kid_pin(p_kid, p_pin);
begin
  if result <> 'ok' then return jsonb_build_object('status', result); end if;
  return jsonb_build_object('status', 'ok', 'books', coalesce((
    select jsonb_agg(jsonb_build_object('slug', g.slug, 'title', g.title, 'subtitle', g.subtitle, 'author', g.author,
      'sessions', g.sessions, 'audience', g.audience, 'cover', g.cover,
      'done', public.shelf_done(coalesce(p.doc, '{}'::jsonb)), 'opened', p.opened_at) order by g.title)
    from public.shelf_access a
    join public.shelf_guides g on g.family_id = a.family_id and g.slug = a.slug
    left join public.shelf_progress p on p.kid_id = a.kid_id and p.slug = a.slug
    where a.kid_id = p_kid), '[]'::jsonb));
end $$;

create function public.shelf_kid_open(p_kid uuid, p_pin text, p_slug text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result text := public.check_kid_pin(p_kid, p_pin); fam uuid; page text; answers jsonb;
begin
  if result <> 'ok' then return jsonb_build_object('status', result); end if;
  select g.family_id, g.html into fam, page from public.shelf_access a
    join public.shelf_guides g on g.family_id = a.family_id and g.slug = a.slug
    where a.kid_id = p_kid and a.slug = p_slug;
  if page is null then return jsonb_build_object('status', 'not_yours'); end if;
  insert into public.shelf_progress (family_id, kid_id, slug) values (fam, p_kid, p_slug)
    on conflict (kid_id, slug) do update set opened_at = now() returning doc into answers;
  return jsonb_build_object('status', 'ok', 'html', page, 'doc', answers);
end $$;

-- Works for any book this kid has opened, even one taken out since, so that
-- what they wrote just before (or while offline) isn't lost.
create function public.shelf_kid_save(p_kid uuid, p_pin text, p_slug text, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result text := public.check_kid_pin(p_kid, p_pin); row_id uuid;
begin
  if result <> 'ok' then return jsonb_build_object('status', result); end if;
  select id into row_id from public.shelf_progress where kid_id = p_kid and slug = p_slug for update;
  if row_id is null then return jsonb_build_object('status', 'not_yours'); end if;
  update public.shelf_progress set doc = public.shelf_merge(doc, p_patch), updated_at = now() where id = row_id;
  return jsonb_build_object('status', 'ok');
end $$;

create function public.shelf_kid_requests(p_kid uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result text := public.check_kid_pin(p_kid, p_pin);
begin
  if result <> 'ok' then return jsonb_build_object('status', result); end if;
  return jsonb_build_object('status', 'ok', 'requests', coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'kid', kid_id, 'title', title, 'author', author, 'why', why,
      'status', status, 'slug', slug, 'at', created_at) order by created_at desc)
    from public.shelf_requests where kid_id = p_kid), '[]'::jsonb));
end $$;

create function public.shelf_kid_request(p_kid uuid, p_pin text, p_title text, p_author text, p_why text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result text := public.check_kid_pin(p_kid, p_pin); -- also holds this kid's PIN row, so two taps count one after the other
begin
  if result <> 'ok' then return jsonb_build_object('status', result); end if;
  if (select count(*) from public.shelf_requests where kid_id = p_kid and status = 'asked') >= 10 then
    return jsonb_build_object('status', 'too_many');
  end if;
  insert into public.shelf_requests (family_id, kid_id, title, author, why)
    values (public.kid_family_id(p_kid), p_kid, trim(p_title), trim(coalesce(p_author, '')), trim(coalesce(p_why, '')));
  return jsonb_build_object('status', 'ok');
end $$;

-- ---------------------------------------------------------------------------
-- Access rules
-- ---------------------------------------------------------------------------

alter table public.shelf_guides enable row level security;
alter table public.shelf_access enable row level security;
alter table public.shelf_requests enable row level security;
alter table public.shelf_progress enable row level security; -- no policies: functions only

create policy "parents keep the guides" on public.shelf_guides for all to authenticated
  using (family_id = (select public.shelf_parent_family()))
  with check (family_id = (select public.shelf_parent_family()));

create policy "parents choose the books" on public.shelf_access for all to authenticated
  using (family_id = (select public.shelf_parent_family()))
  with check (family_id = (select public.shelf_parent_family())
    and exists (select 1 from public.kids k where k.id = kid_id and k.family_id = shelf_access.family_id));

create policy "parents see requests" on public.shelf_requests for select to authenticated
  using (family_id = (select public.shelf_parent_family()));
create policy "parents ask as themselves" on public.shelf_requests for insert to authenticated
  with check (family_id = (select public.shelf_parent_family()) and user_id = (select auth.uid()) and kid_id is null);
create policy "parents answer" on public.shelf_requests for update to authenticated
  using (family_id = (select public.shelf_parent_family())) with check (family_id = (select public.shelf_parent_family()));
create policy "parents delete" on public.shelf_requests for delete to authenticated
  using (family_id = (select public.shelf_parent_family()));

-- Supabase opens new tables and functions to its API roles by default: close them, then allow only what the app uses.
revoke all on public.shelf_guides, public.shelf_access, public.shelf_progress, public.shelf_requests from public, anon, authenticated;
grant select, insert, update, delete on public.shelf_guides to authenticated;
grant select, insert, delete on public.shelf_access to authenticated;
grant select, delete, insert (family_id, user_id, title, author, why), update (status, slug) on public.shelf_requests to authenticated;

revoke execute on function
  public.shelf_parent_family(), public.shelf_need_parent(), public.shelf_done(jsonb), public.shelf_merge(jsonb, jsonb),
  public.shelf_open(text), public.shelf_save(text, jsonb), public.shelf_my_progress(), public.shelf_kid_progress(),
  public.shelf_kid_books(uuid, text), public.shelf_kid_open(uuid, text, text), public.shelf_kid_save(uuid, text, text, jsonb),
  public.shelf_kid_requests(uuid, text), public.shelf_kid_request(uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function
  public.shelf_parent_family(),
  public.shelf_open(text), public.shelf_save(text, jsonb), public.shelf_my_progress(), public.shelf_kid_progress(),
  public.shelf_kid_books(uuid, text), public.shelf_kid_open(uuid, text, text), public.shelf_kid_save(uuid, text, text, jsonb),
  public.shelf_kid_requests(uuid, text), public.shelf_kid_request(uuid, text, text, text, text)
  to authenticated;

commit;
