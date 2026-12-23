-- The family every test uses: Dad and Mom, the kids' tablet, Ava (1234), Ben (5678), Cal (no PIN), and another family's Sam.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000d', 'dad@example.com'), ('00000000-0000-0000-0000-00000000000a', 'mom@example.com'),
  ('00000000-0000-0000-0000-0000000000de', 'tablet@example.com'), ('00000000-0000-0000-0000-000000000005', 'sam@example.com');
create function tests.be(who text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case who when 'dad' then '00000000-0000-0000-0000-00000000000d' when 'mom' then '00000000-0000-0000-0000-00000000000a'
    when 'tablet' then '00000000-0000-0000-0000-0000000000de' when 'sam' then '00000000-0000-0000-0000-000000000005' else '' end, false) $$;
-- Reads past the access rules, for building tests and checking results.
create function tests.kid(n text) returns uuid language sql stable security definer as $$ select id from public.kids where name = n $$;
create function tests.fam(n text) returns uuid language sql stable security definer as $$ select id from public.families where name = n $$;
grant execute on all functions in schema tests to anon, authenticated;

set role authenticated;
select tests.be('dad');
select public.create_family('Ours', 'Dad', 'UTC');
select public.add_family_member('mom@example.com', 'parent', 'Mom');
select public.add_family_member('tablet@example.com', 'device', 'Tablet');
insert into public.kids (family_id, name, avatar) select public.my_family_id(), n, '🦊' from unnest(array['Ava', 'Ben', 'Cal']) n;
select public.set_kid_pin(tests.kid('Ava'), '1234'), public.set_kid_pin(tests.kid('Ben'), '5678');
select tests.be('sam');
select public.create_family('Theirs', 'Sam', 'UTC');
insert into public.kids (family_id, name) values (public.my_family_id(), 'Zed');
select public.set_kid_pin(tests.kid('Zed'), '9999');
