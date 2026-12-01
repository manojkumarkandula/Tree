# Family Heritage — interactive family tree & genealogy platform

A shared, interconnected family record. Everyone appears once in one tree; any visitor can pick
**“Who are you in this family?”** and every relationship is then described from their point of view
(“your paternal uncle”, “your husband’s maternal first cousin”…). Mobile-first, installable, and it
works offline.

- **Frontend:** React 19 + TypeScript, Tailwind CSS 4, React Flow (`@xyflow/react`) with a custom generational layout, PWA (Workbox) + IndexedDB
- **Backend:** Node.js (≥ 20) + Express 5, PostgreSQL (`pg`), zod validation, bcrypt, helmet, rate limiting
- **Local dev without Postgres:** embedded [PGlite](https://pglite.dev) (the real Postgres engine compiled to WASM)

> A new installation starts with an **empty tree**. After creating the administrator, use
> **Add the first person** on the home screen and build the family from there.

---

## Features

| Area | What you get |
|---|---|
| Family tree | Couples side by side, children below, generation colour bands, zoom/pan/pinch, expand/collapse branches, search-to-focus. Views: **Family tree**, **Descendants**, **Ancestors**, **Compact** (phone-friendly card navigator), **Overview** (whole family at a glance). |
| Profiles | All personal fields, photo, privacy level, marriages (multiple, with status/dates/places), parents (biological/adoptive/step/foster/guardian), step-parents, siblings & half-siblings, children, grandparents, grandchildren, uncles/aunts, nephews/nieces, cousins — every name clickable. |
| Multi-perspective engine | `client/src/lib/kinship.ts` computes relationships from the graph: lowest common ancestors → parent/child, siblings (full/half), uncles/aunts (paternal/maternal, great-), nephews/nieces (grand-), cousins of any degree and removal, adoptive relations, spouses/ex-spouses/late spouses, in-laws, step-relations, step-siblings; anything else is described as an honest path (“father’s wife’s brother”) — nothing is invented. |
| Telugu relationship names | Relationships are shown with the Telugu word in English letters plus the exact relation, e.g. **Babai (your father's younger brother)**, **Atthayya**, **Bava**, **Menakodalu** — elder/younger from birth dates, step-relations named directly. Words live in one table in `client/src/lib/telugu.ts`; switch to English-only in **Settings**. Every relative gets a word: distant ones are named by generation, gender and age, e.g. **Mavayya**; when a close-family word names someone who is not that by blood, it says so: **Kuthuru (not by blood, but by relation)**. |
| Updates | The app checks for a new version on start, when it comes back into view and every 10 minutes, and installs it automatically (unless a form is being edited). The menu shows the version number. |
| Tree interaction | Tapping a person makes all their direct connections (parents, partners, children) glow. Admins can turn on **Move people** and drag anyone to a new spot (on a computer, drag on empty space to box-select a group and move it together); the links stretch to follow, links stretch live while dragging and re-plan their tracks around the new positions (a couple moves together, so partner lines stay short); when you drop someone, that sets their place between their new neighbours and the whole tree re-arranges around it, evenly packed with no gaps, everyone close to their own family and links at their shortest, relationships never change, and the positions are saved for everyone. Moved people stay tidy when the family grows: never on top of someone, within their own generation's row (free to slide sideways), and never far outside the tree's area. People not yet connected to anyone wait in a row under the tree (**Reset** restores the automatic arrangement). The layout stays compact (empty strips running down the tree are closed up). Lines never overlap or run through people; unavoidable crossings (some cousin marriages) are drawn with a small bridge. |
| Smart Relationship Finder | Any two people → exact relationship, reverse relationship, plain-words chain, common ancestors, visual path, alternative paths, and the connection highlighted in the tree. |
| Public / editing | Anyone can browse. Editing requires sign-in **and** an editor/admin role. Admins manage users & roles, settings, deleted records, backups. |
| Data integrity | One identity per person; one structured row per parent–child link (bidirectional by construction); marriages stored separately; unknown parents/dates allowed; cycle prevention; duplicate detection + safe merge; soft delete + restore; optimistic version checks; full audit log. |
| Search & history | Search by any name, nickname, birth year, place or branch with filters (living, gender, generation, branch, location). Timeline of births, marriages, divorces, deaths, migrations and milestones; statistics dashboard. |
| Offline (PWA) | Installable; app shell cached by a service worker; last tree snapshot in IndexedDB; offline search, profiles and photos already viewed. Offline edits go to a sync queue (shown with a dashed outline + “Saved locally”), sync automatically, and conflicts are shown side by side — **nothing is discarded without your decision**. Credentials are never stored (httpOnly cookie). |

## Run locally

Requirements: Node.js 20+ (no database install needed).

```bash
npm install                  # server dependencies
npm --prefix client install  # client dependencies
cp .env.example .env         # then set ADMIN_EMAIL / ADMIN_PASSWORD (or use /setup)
npm run build                # builds the PWA into client/dist
npm start                    # http://localhost:3000
```

Data is stored in `./.data/pglite`. To use a real PostgreSQL instead, set `DATABASE_URL`.

**Hot-reload development** (two terminals):

```bash
npm run dev          # API on :3000 (restarts on change)
npm run dev:client   # Vite on :5173, proxies /api to :3000
```

### First administrator

Either set `ADMIN_EMAIL` + `ADMIN_PASSWORD` before the first start, **or** open `/setup` while no
accounts exist (in production `/setup` also requires `SETUP_TOKEN`). After that, invite people in
**Menu → Users & permissions** and give them the `editor` role to let them edit.

## Tests

```bash
npm test
```

- `server/test/api.test.js` — 15 integration tests against a real (embedded) Postgres: public viewing,
  unauthorised edits, CSRF, viewer-cannot-edit, bidirectional links, cycle prevention, multiple spouses,
  incomplete data, stale-edit conflicts, safe delete/restore, duplicate merge, privacy masking, audit log,
  persistence across restart.
- `client/src/lib/layout.stress.test.ts` — layout checked on 150 random families (cousin marriages, menarikam, remarriage) at three sizes: no overlapping links, no unbridged crossings, no links through people.
- `client/src/lib/telugu.test.ts` — Telugu-term tests (uncles/aunts by age and side, cross/parallel cousins, in-laws, step-relations, unknown birth order, English-only mode).
- `client/src/lib/kinship.test.ts` — 40 relationship-engine tests: perspective switching (the same person
  described differently for James, Thomas, Lily…), paternal/maternal, great-/grand- terms, cousins removed,
  half/step/adoptive, ex and late spouses, in-laws, path-only connections, unknown data, generations.

Offline editing, sync and conflict resolution were verified in the browser (edit while the server was
down → reload offline → reconnect → auto-sync; competing edit → conflict → “Keep mine”).

## Deploy to Render

1. Push this folder to a GitHub/GitLab repository.
2. In Render: **New → Blueprint**, choose the repo. `render.yaml` creates:
   - a **PostgreSQL** database (`family-heritage-db`), and
   - a **Node web service** with `npm ci && npm run build` / `npm start`, health check `/api/health`,
     and `DATABASE_URL` wired to the database.
3. After the first deploy, copy the generated `SETUP_TOKEN` from the service’s **Environment** tab,
   open `https://<your-app>.onrender.com/setup` and create the administrator.
4. Sign in and tap **Add the first person**. Invite relatives from **Menu → Users & permissions**
   (give them the `editor` role if they should be able to edit).

**Persistence:** all data — people, relationships, users, sessions, audit history *and photos* — lives in
PostgreSQL, so redeploys never lose anything (Render’s web-service disk is ephemeral and is not used).
Use a paid Render Postgres plan for durable data and automatic backups; free databases expire. You can
also download a JSON backup any time from **Admin → Export backup**.

Migrations (`server/migrations/*.sql`) run automatically at start-up and are tracked in
`schema_migrations`; `npm run migrate` runs them manually. Logs are JSON lines in production
(Render → Logs).

### Environment variables

See [`.env.example`](.env.example). Key ones: `DATABASE_URL`, `SETUP_TOKEN` or `ADMIN_EMAIL`/`ADMIN_PASSWORD`,
`DATABASE_SSL` (only for external connections), `MAX_PHOTO_BYTES`.

## Project structure

```
server/
  migrations/001_init.sql   normalized schema (persons, parent_child, unions, events, photos,
                            users, sessions, change_log, settings)
  src/index.js              Express app, security headers, static PWA hosting
  src/routes/family.js      tree, people, relationships, events, photos, duplicates, merge, history
  src/routes/account.js     auth, users & roles, settings, demo data, export
  src/services.js           privacy projection, audit log, cycle/duplicate checks
  src/demo-data.js          fictional test family (used only by the automated tests)
client/src/
  lib/graph.ts              family graph (bidirectional adjacency, generations)
  lib/kinship.ts            relationship engine
  lib/layout.ts             couple-aware tree layout
  lib/offline.ts            IndexedDB snapshot + sync queue
  store.tsx                 app state, sync/conflict handling
  pages/                    Home, Profile, Finder, Timeline, Stats, Search, Login/Setup,
                            Admin, Edit person, Users, Settings, Sync
docs/API.md                 REST API reference
render.yaml                 Render Blueprint
```

## Privacy

- Per-profile privacy: **public** (full), **limited** (name + birth year), **private** (anonymous
  placeholder that keeps the tree connected). Optional “protect living people” setting.
- Internal notes are only shown to signed-in users. Anonymous visitors cannot load photos of non-public profiles.
- Logging out clears the locally cached copy of family-only data.
