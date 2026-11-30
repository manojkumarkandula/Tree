# API reference

Base path: `/api`. All bodies are JSON unless noted. Errors look like
`{ "error": "code", "message": "Human readable" }`.

**Security conventions**

- Sessions use an `httpOnly`, `SameSite=Lax` cookie (`fh_session`), `Secure` in production.
- Every non-GET request must send the header `X-Requested-With: fetch` (CSRF protection).
- Roles: `public` (no login) → `viewer` → `editor` → `admin`. Signing in alone grants nothing beyond `viewer`.
- Login/setup endpoints are rate-limited (20 per 15 min per IP). Accounts lock for 15 min after 8 failures.

## Health

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/health` | public | `{ ok, database: "postgres" \| "pglite" }` |

## Family data

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/tree` | public* | Whole tree snapshot: `persons`, `parentChild`, `unions`, `events`, `settings`, `viewerRole`. Private fields are masked for anonymous visitors. *Requires sign-in when public viewing is disabled. |
| GET | `/persons/:id` | public | One person (privacy-projected). |
| POST | `/persons` | editor | Create. Optional client-generated `id` (used for offline creation) and optional `link: { as: "parent"\|"child"\|"spouse", personId, type?, unionStatus? }` to connect atomically. |
| PUT | `/persons/:id` | editor | Partial update. Send `version` for optimistic concurrency → `409 conflict` with `current` if stale. Add `force: true` to overwrite. |
| DELETE | `/persons/:id` | editor | Soft delete (relationships kept hidden; restorable). |
| GET | `/persons-deleted` | admin | Deleted / merged profiles. |
| POST | `/persons/:id/restore` | admin | Restore a deleted profile with its relationships. |
| POST | `/persons/merge` | editor | `{ keepId, removeId }` – moves relationships (skipping duplicates/cycles), fills empty fields, archives the merged profile. |
| GET | `/duplicates` | editor | Suggested duplicate pairs with a score. |

### Person fields

`first_name, middle_name, last_name, legal_name, nickname, alt_names, gender (male|female|other|unknown),
birth_date, death_date (YYYY | YYYY-MM | YYYY-MM-DD | null), is_living, birth_place, current_location,
nationality, occupation, biography, notes (signed-in only), branch, photo_id, privacy (public|limited|private)`.
At least one of first name, last name or nickname is required.

## Relationships

| Method | Path | Role | Description |
|---|---|---|---|
| POST | `/parent-child` | editor | `{ parent_id, child_id, type }` – `type`: biological, adoptive, step, foster, guardian. Rejects self-links (400), duplicates (409), cycles (422 `cycle`), and spouse-as-parent. |
| PATCH | `/parent-child/:id` | editor | Change `type` / `notes`. |
| DELETE | `/parent-child/:id` | editor | Remove the link only (both people remain). |
| POST | `/unions` | editor | `{ partner1_id, partner2_id, status, marriage_date, marriage_place, end_date, notes }`. Status: married, divorced, separated, widowed, partnership, engaged, annulled. Multiple unions per person allowed. |
| PUT | `/unions/:id` | editor | Update (supports `version` / `force`). |
| DELETE | `/unions/:id` | editor | Delete the marriage record. |

One `parent_child` row is a single structured edge — it is read as "A is parent of B" **and** "B is child of A",
so the two sides can never disagree.

## Events (timeline)

| Method | Path | Role |
|---|---|---|
| POST | `/events` | editor — `{ title, type, event_date, place, description, person_id? }` |
| PUT | `/events/:id` | editor |
| DELETE | `/events/:id` | editor |

Births, deaths, marriages and divorces are derived automatically from people and unions.

## Photos

| Method | Path | Role | Description |
|---|---|---|---|
| POST | `/photos` | editor | Raw body `image/jpeg`, `image/png` or `image/webp` (≤ `MAX_PHOTO_BYTES`). Content is checked by magic bytes. Returns `{ id, url }`. |
| GET | `/photos/:id` | public* | *Anonymous visitors only get photos attached to a publicly visible profile. |

Photos are stored in PostgreSQL (`photos.data BYTEA`), so they survive redeploys without external storage.

## Authentication

| Method | Path | Description |
|---|---|---|
| GET | `/auth/me` | `{ user }` or `{ user: null }` |
| GET | `/auth/setup-status` | `{ needsSetup, tokenRequired }` |
| POST | `/auth/setup` | First admin (only while zero users exist): `{ email, password, display_name, setup_token }` |
| POST | `/auth/login` | `{ email, password }` |
| POST | `/auth/logout` | Ends the session |
| POST | `/auth/change-password` | `{ current, next }` – signs out other devices |

Passwords: ≥ 10 characters with letters and numbers, hashed with bcrypt (cost 12).

## Administration

| Method | Path | Role | Description |
|---|---|---|---|
| GET | `/users` | admin | List users |
| POST | `/users` | admin | `{ email, password, display_name, role }` |
| PATCH | `/users/:id` | admin | `{ role?, is_active?, display_name?, password?, person_id? }` (role/activation changes revoke sessions) |
| DELETE | `/users/:id` | admin | Delete a user (records are kept) |
| GET | `/settings` | public | `{ siteName, tagline, hideLivingFromPublic, allowPublicView }` |
| PUT | `/settings` | admin | Update settings |
| GET | `/history?entityId=&limit=` | editor | Audit log with before/after JSON |
| GET | `/admin/stats` | admin | Counts and database type |
| GET | `/admin/export` | admin | Full JSON backup download |
| POST | `/admin/demo/clear` | admin | Delete all `is_demo` records |
| POST | `/admin/demo/load` | admin | Load the demo family |
