# Family study shelf

One place for a family's interactive study guides. Everyone gets their own shelf and their own saved answers, on any device.

- **Parents** add guides, put any book in any kid's section, and see how far each kid has got (never what they wrote).
- **Kids** tap their picture, enter their PIN, and see only their own books.
- **Anyone** can request a book. Parents see the requests, copy one for Claude, and mark it when the guide is on the shelf.
- **Launch with Edge** (on Windows) opens the same book in Edge, which has the most natural reading voices.
- **Guides** run in a sealed frame: they can save answers, but can't reach the shelf, the sign-in or each other.

Without a database it runs with a pretend family and one sample guide. The real guides are never in this repo.

## Try it

    node dev.mjs

Then open http://localhost:4178. If `../study-guides/shelf` exists, the pretend family gets those books; only this PC can see them.

## Set it up for real

See [docs/SETUP.md](docs/SETUP.md). It uses the same Supabase project and logins as Bank of Dad.

## How it fits together

| File | What it does |
| --- | --- |
| `app.js` | The screens |
| `frame.js`, `bridge.js` | Open a guide in its sealed frame and pass its saves out |
| `work.js`, `progress.js` | Save answers one by one, keep them on the device while offline, and merge devices |
| `cloud.js` | The real family (Supabase) |
| `demo.js` | The pretend family |
| `meta.js` | Reads a guide's title, sessions and cover |
| `links.js` | Links to a book, to Edge, and the text of a request for Claude |
| `supabase/shelf.sql` | Tables and access rules |
| `build-site.sh` | The exact list of files that get published |

## Tests

    node --test "test/*.test.mjs"

The database tests need Postgres 16 and copies of `bank-of-dad` and `money-for-couples`; see `.github/workflows/deploy.yml`.
`test/drive.html` (with `dev.mjs` running) has `crawl('<guide>')`, `buttons('<guide>')` and `pair()`, which fill in a whole guide and check that everything comes back.
