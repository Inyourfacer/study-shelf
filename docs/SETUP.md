# Setting up the shelf

The shelf uses Bank of Dad's Supabase project. If Bank of Dad isn't connected yet, do that first (its own setup guide), including:

- a login for each parent,
- the kids' shared tablet login,
- each kid, with a 4-digit PIN.

## 1. Add the shelf's tables

1. In Supabase, open **SQL Editor** and start a new query.
2. Paste in all of [`supabase/shelf.sql`](../supabase/shelf.sql) and press **Run**.

It only adds things whose names start with `shelf_`. If it says "already exists", it has been run before and nothing changed.

For the two parents to share *Money for Couples*, also run `supabase/mfc_with_bank_of_dad.sql` from the money-for-couples repo, once.

## 2. Tell the site where to look

In this repo on GitHub: **Settings → Secrets and variables → Actions → Variables**. Add the same two values Bank of Dad uses:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`

Both are meant to be public. **Never put the `service_role` key here**: it skips every rule.

## 3. Turn on the site

**Settings → Pages → Source: GitHub Actions**, then **Actions → Test and deploy → Run workflow**.

## 4. Add the guides

Sign in as a parent. Under **All books**, drop in each `.html` file from `study-guides/shelf`, one at a time. Then open each kid's tab and press **Add a book**.

## Good to know

- **On a device the kids share, sign in with the tablet login**, not a parent's. With a parent signed in, anyone holding the device can open the parent's side.
- Signing out of the shelf also signs that device out of Bank of Dad, and the other way round, because both live at the same address.
- Using the shelf never opens a kid's bank account or starts interest.
- Edge keeps its own sign-in, so sign in there once too. Its natural voices send the text being read to Microsoft; answers aren't part of that.
- Requests wait on the shelf: nothing is emailed. Parents see the count on the **Requests** tab when they open it.
- Five wrong PINs lock that kid for a minute, in both apps.
- A parent can change a kid's PIN, so a kid's answers are private by courtesy, not from a determined parent.
