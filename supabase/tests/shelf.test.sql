-- A signed-in user, as the app is. Without this the tests would run as the superuser, who skips every rule.
set role authenticated;
select tests.ok(current_user = 'authenticated', 'testing as a signed-in user');

-- ---------- Guides ----------
select tests.be('dad');
insert into public.shelf_guides (family_id, slug, title, sessions, audience, html) values
  (public.my_family_id(), 'mo', 'Mo', 7, 'kids', '<p>mo</p>'), (public.my_family_id(), 'teen', 'Teen', 9, 'teens', '<p>teen</p>'), (public.my_family_id(), 'adult', 'Adult', 22, 'adults', '<p>adult</p>');
select tests.be('mom');
select tests.ok(tests.count('select * from public.shelf_guides') = 3, 'the other parent sees the same guides');
select tests.throws(format($$insert into public.shelf_guides (family_id, slug, title, sessions, html) values (%L, 'x', 'X', 1, 'x')$$, tests.fam('Theirs')), 'row-level security', 'a parent can''t add a guide to another family');
select tests.throws(format($$update public.shelf_guides set family_id = %L where slug = 'mo'$$, tests.fam('Theirs')), 'row-level security', 'a parent can''t move a guide to another family');
select tests.be('sam');
select tests.ok(tests.count('select * from public.shelf_guides') = 0, 'another family sees none of our guides');
select tests.throws($$select public.shelf_open('mo')$$, 'isn''t on the shelf', 'another family can''t open one');
insert into public.shelf_guides (family_id, slug, title, sessions, html) values (public.my_family_id(), 'mo', 'Their Mo', 7, 'theirs');
select tests.ok(public.shelf_open('mo') ->> 'html' = 'theirs', 'two families can each have a guide with the same id');

-- ---------- Any book can go in any kid's section ----------
select tests.be('dad');
insert into public.shelf_access (kid_id, slug, family_id) values (tests.kid('Ava'), 'teen', public.my_family_id()), (tests.kid('Ava'), 'adult', public.my_family_id()), (tests.kid('Ben'), 'mo', public.my_family_id());
select tests.ok(tests.count('select * from public.shelf_access') = 3, 'a parent can add any book, adult ones too');
select tests.throws(format($$insert into public.shelf_access (kid_id, slug, family_id) values (%L, 'mo', %L)$$, tests.kid('Zed'), tests.fam('Ours')), 'row-level security', 'not to another family''s kid');
select tests.throws(format($$insert into public.shelf_access (kid_id, slug, family_id) values (%L, 'nope', %L)$$, tests.kid('Ava'), tests.fam('Ours')), 'foreign key', 'only books on the shelf');
select tests.be('sam');
select tests.ok(tests.count('select * from public.shelf_access') = 0, 'another family can''t see who has what');
delete from public.shelf_access;

-- ---------- The kids' tablet ----------
select tests.be('tablet');
select tests.ok(tests.count('select * from public.shelf_guides') = 0, 'the tablet can''t list guides');
select tests.ok(tests.count('select * from public.shelf_access') = 0, 'the tablet can''t list sections');
select tests.throws(format($$insert into public.shelf_access (kid_id, slug, family_id) values (%L, 'adult', %L)$$, tests.kid('Ben'), tests.fam('Ours')), 'row-level security', 'the tablet can''t add books');
select tests.throws($$insert into public.shelf_guides (family_id, slug, title, sessions, html) values (public.my_family_id(), 'x', 'X', 1, 'x')$$, 'row-level security', 'the tablet can''t add guides');
delete from public.shelf_guides;
select tests.throws($$select public.shelf_open('adult')$$, 'Only parents', 'the tablet can''t open a guide the parents'' way');
select tests.throws($$select public.shelf_kid_progress()$$, 'Only parents', 'the tablet can''t see everyone''s progress');
select tests.ok(public.shelf_kid_books(tests.kid('Ava'), '1234') #>> '{books,0,slug}' = 'adult' and jsonb_array_length(public.shelf_kid_books(tests.kid('Ava'), '1234') -> 'books') = 2, 'Ava sees her two books');
select tests.ok(not public.shelf_kid_books(tests.kid('Ava'), '1234')::text like '%<p>%', 'the list doesn''t carry the pages');
select tests.ok(public.shelf_kid_open(tests.kid('Ava'), '1234', 'teen') ->> 'html' = '<p>teen</p>', 'Ava opens hers');
select tests.ok(public.shelf_kid_open(tests.kid('Ava'), '1234', 'mo') = '{"status":"not_yours"}', 'but not Ben''s');
select tests.ok(public.shelf_kid_save(tests.kid('Ava'), '1234', 'mo', '{"/a":[1,1]}') = '{"status":"not_yours"}', 'and can''t save to one she never opened');
select tests.ok(public.shelf_kid_books(tests.kid('Ben'), '1234') = '{"status":"wrong"}', 'Ava''s PIN doesn''t open Ben''s shelf');
select tests.ok(public.shelf_kid_open(tests.kid('Ben'), '1234', 'mo') = '{"status":"wrong"}', 'or his book');
select tests.ok(public.shelf_kid_save(tests.kid('Ben'), null, 'mo', '{}') = '{"status":"wrong"}', 'an empty PIN is a wrong PIN');
select tests.ok(public.shelf_kid_books(tests.kid('Cal'), '0000') = '{"status":"no_pin"}', 'a kid without a PIN is told so');
select tests.throws(format($$select public.shelf_kid_books(%L, '9999')$$, tests.kid('Zed')), 'Not your family', 'another family''s kid is refused');
select public.shelf_kid_books(tests.kid('Ben'), '0000') from generate_series(1, 2);
select tests.ok(public.shelf_kid_books(tests.kid('Ben'), '5678') = '{"status":"locked"}', 'five wrong tries lock it, across all the kid functions');
select tests.ok(tests.count('select * from public.kids where account_opened_on is not null') = 0, 'reading never opens a bank account');

-- ---------- Answers ----------
select tests.ok(public.shelf_kid_save(tests.kid('Ava'), '1234', 'teen', '{"/s/ans/q1":[100,"first"],"/s/done/one":[100,true],"/s/done/two":[100,false],"/x":[100,true]}') = '{"status":"ok"}', 'Ava saves');
select public.shelf_kid_save(tests.kid('Ava'), '1234', 'teen', '{"/s/ans/q1":[50,"older"],"/s/ans/q2":[50,"new"]}');
select tests.ok(public.shelf_kid_open(tests.kid('Ava'), '1234', 'teen') -> 'doc' = '{"/s/ans/q1":[100,"first"],"/s/ans/q2":[50,"new"],"/s/done/one":[100,true],"/s/done/two":[100,false],"/x":[100,true]}', 'an older answer never replaces a newer one');
select public.shelf_kid_save(tests.kid('Ava'), '1234', 'teen', '{"/s/ans/q1":[100,"same time"],"/s/ans/q2":[60]}');
select tests.ok(public.shelf_kid_open(tests.kid('Ava'), '1234', 'teen') -> 'doc' @> '{"/s/ans/q1":[100,"same time"]}' and public.shelf_kid_open(tests.kid('Ava'), '1234', 'teen') -> 'doc' -> '/s/ans/q2' = '[60]', 'equal times take the later save, and removals are kept');
select tests.throws(format($$select public.shelf_kid_save(%L, '1234', 'teen', %L)$$, tests.kid('Ava'), p), 'right form', 'refuses ' || p) from unnest(array['[]', '{"/a":1}', '{"/a":["x",1]}', '{"/a":[]}', '{"/a":[1,2,3]}', '{"a":[1,2]}', 'null']) p;
select tests.throws(format($$select public.shelf_kid_save(%L, '1234', 'teen', null)$$, tests.kid('Ava')), 'right form', 'refuses nothing at all');
select tests.throws($$select * from public.shelf_progress$$, 'permission denied', 'the tablet can''t read answers directly');
select tests.throws($$select public.shelf_merge('{}', '{}')$$, 'permission denied', 'helpers are closed');

select tests.be('dad');
select tests.throws($$select * from public.shelf_progress$$, 'permission denied', 'nor can a parent');
select tests.ok(public.shelf_kid_progress() -> tests.kid('Ava')::text -> 'teen' ->> 'done' = '1', 'a parent sees one session done');
select tests.ok(not public.shelf_kid_progress()::text like '%same time%', 'but not what she wrote');
select tests.throws($$select public.shelf_save('mo', '{"/a":[1,1]}')$$, 'Open this guide', 'a parent opens before saving');
select public.shelf_open('teen');
select public.shelf_save('teen', '{"/s/ans/q1":[1,"dad"]}');
select tests.ok(public.shelf_open('teen') -> 'doc' = '{"/s/ans/q1":[1,"dad"]}', 'Dad''s answers are his own, not Ava''s');
select tests.ok(public.shelf_my_progress() -> 'teen' ->> 'done' = '0', 'and he sees his own progress');
select tests.be('mom');
select tests.ok(public.shelf_open('teen') -> 'doc' = '{}', 'Mom doesn''t get Dad''s');
select tests.be('sam');
select tests.ok(public.shelf_kid_progress() = '{}', 'another family sees no progress');

-- ---------- Taking out, removing, updating ----------
select tests.be('dad');
delete from public.shelf_access where kid_id = tests.kid('Ava') and slug = 'teen';
select tests.be('tablet');
select tests.ok(public.shelf_kid_open(tests.kid('Ava'), '1234', 'teen') = '{"status":"not_yours"}', 'a book taken out can''t be opened');
select tests.ok(public.shelf_kid_save(tests.kid('Ava'), '1234', 'teen', '{"/s/ans/late":[200,"offline"]}') = '{"status":"ok"}', 'what she wrote just before still arrives');
select tests.be('dad');
insert into public.shelf_access (kid_id, slug, family_id) values (tests.kid('Ava'), 'teen', public.my_family_id());
select tests.be('tablet');
select tests.ok(public.shelf_kid_open(tests.kid('Ava'), '1234', 'teen') -> 'doc' @> '{"/s/ans/q1":[100,"same time"],"/s/ans/late":[200,"offline"]}', 'adding it back brings her answers back');
select tests.be('mom');
insert into public.shelf_guides (family_id, slug, title, sessions, html) values (public.my_family_id(), 'teen', 'Teen 2', 9, '<p>v2</p>')
  on conflict (family_id, slug) do update set family_id = excluded.family_id, slug = excluded.slug, title = excluded.title, html = excluded.html;
select tests.be('tablet');
select tests.ok(public.shelf_kid_open(tests.kid('Ava'), '1234', 'teen') @> '{"html":"<p>v2</p>","doc":{"/s/ans/late":[200,"offline"]}}', 'a new version keeps her answers and her section');
select tests.be('dad');
delete from public.shelf_guides where slug = 'teen';
select tests.ok(tests.count($$select * from public.shelf_access where slug = 'teen'$$) = 0, 'removing a guide takes it out of every section');
insert into public.shelf_guides (family_id, slug, title, sessions, html) values (public.my_family_id(), 'teen', 'Teen 3', 9, 'v3');
insert into public.shelf_access (kid_id, slug, family_id) values (tests.kid('Ava'), 'teen', public.my_family_id());
select tests.be('tablet');
select tests.ok(public.shelf_kid_open(tests.kid('Ava'), '1234', 'teen') -> 'doc' ? '/s/ans/late', 'and its answers are there if it comes back');

-- ---------- Asking for a book ----------
reset role; update public.kid_pins set locked_until = null, failed_attempts = 0; set role authenticated;
select tests.be('tablet');
select tests.ok(public.shelf_kid_request(tests.kid('Ava'), '1234', ' Holes ', null, 'It''s <b>good</b>') = '{"status":"ok"}', 'Ava asks for a book');
select tests.ok(public.shelf_kid_requests(tests.kid('Ava'), '1234') #> '{requests,0}' @> '{"title":"Holes","author":"","why":"It''s <b>good</b>","status":"asked"}', 'and sees it, exactly as typed');
select tests.ok(public.shelf_kid_requests(tests.kid('Ben'), '5678') = '{"status":"ok","requests":[]}', 'Ben doesn''t see it');
select tests.ok(public.shelf_kid_requests(tests.kid('Ava'), '5678') = '{"status":"wrong"}', 'not even by asking for Ava''s with his PIN');
select tests.ok(public.shelf_kid_request(tests.kid('Ava'), '5678', 'X', '', '') = '{"status":"wrong"}', 'nor can he ask in her name');
select tests.throws(format($$select public.shelf_kid_request(%L, '1234', %L, '', '')$$, tests.kid('Ava'), x), 'violates', 'a request needs a sensible title') from unnest(array['  ', repeat('x', 151)]) x;
select tests.throws(format($$select public.shelf_kid_request(%L, '1234', 'T', '', %L)$$, tests.kid('Ava'), repeat('x', 501)), 'violates', 'and a short reason');
select public.shelf_kid_request(tests.kid('Ava'), '1234', 'Book ' || n, '', '') from generate_series(2, 10) n;
select tests.ok(public.shelf_kid_request(tests.kid('Ava'), '1234', 'One more', '', '') = '{"status":"too_many"}', 'ten waiting at most');
select tests.ok(tests.count('select * from public.shelf_requests') = 0, 'the tablet can''t list requests');
select tests.throws($$insert into public.shelf_requests (family_id, user_id, title) values (public.my_family_id(), auth.uid(), 'x')$$, 'row-level security', 'or add one the parents'' way');
select tests.be('sam');
select tests.ok(tests.count('select * from public.shelf_requests') = 0, 'another family sees none');
update public.shelf_requests set status = 'no'; delete from public.shelf_requests;
select tests.be('mom');
select tests.ok(tests.count($$select * from public.shelf_requests where status = 'asked'$$) = 10, 'a parent sees all ten, untouched by the other family');
insert into public.shelf_requests (family_id, user_id, title) values (public.my_family_id(), auth.uid(), 'Mom''s pick');
select tests.throws($$insert into public.shelf_requests (family_id, user_id, title) values (public.my_family_id(), '00000000-0000-0000-0000-00000000000d', 'x')$$, 'row-level security', 'a parent can''t ask in the other''s name');
select tests.throws($$insert into public.shelf_requests (family_id, user_id, title) values (tests.fam('Theirs'), auth.uid(), 'x')$$, 'row-level security', 'or in another family');
select tests.throws($$update public.shelf_requests set title = 'changed'$$, 'permission denied', 'or reword a request');
update public.shelf_requests set status = 'shelf', slug = 'mo' where title = 'Holes';
select tests.be('tablet');
select tests.ok(public.shelf_kid_requests(tests.kid('Ava'), '1234') -> 'requests' @> '[{"title":"Holes","status":"shelf","slug":"mo"}]', 'Ava sees it''s on the shelf');
select tests.ok(public.shelf_kid_request(tests.kid('Ava'), '1234', 'One more', '', '') = '{"status":"ok"}', 'and can ask for another');
select tests.ok(tests.count('select 1 from public.kids where account_opened_on is not null') = 0, 'still no bank account opened');

-- ---------- Not signed in ----------
reset role; select tests.be('nobody'); set role anon;
select tests.throws($$select * from public.shelf_guides$$, 'permission denied', 'signed out: no guides');
select tests.throws($$select public.shelf_kid_books(gen_random_uuid(), '1234')$$, 'permission denied', 'signed out: no kid functions');
select tests.throws($$select * from public.shelf_requests$$, 'permission denied', 'signed out: no requests');
select tests.throws($$select public.shelf_open('mo')$$, 'permission denied', 'signed out: nothing opens');
reset role;
select tests.ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'shelf\_%' and has_function_privilege('anon', p.oid, 'execute')), 'no shelf function is open to the public');
