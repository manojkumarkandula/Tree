-- Family Heritage: initial schema
-- Graph model on relational tables:
--   persons        = nodes
--   parent_child   = directed edges (parent -> child), typed
--   unions         = undirected partner edges (marriages / partnerships), multiple allowed

CREATE TABLE IF NOT EXISTS photos (
  id          UUID PRIMARY KEY,
  mime        TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  data        BYTEA NOT NULL,
  size_bytes  INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS persons (
  id                UUID PRIMARY KEY,
  first_name        TEXT NOT NULL DEFAULT '',
  middle_name       TEXT NOT NULL DEFAULT '',
  last_name         TEXT NOT NULL DEFAULT '',
  legal_name        TEXT NOT NULL DEFAULT '',
  nickname          TEXT NOT NULL DEFAULT '',
  alt_names         TEXT NOT NULL DEFAULT '',
  gender            TEXT NOT NULL DEFAULT 'unknown'
                    CHECK (gender IN ('male','female','other','unknown')),
  birth_date        TEXT,           -- ISO partial: YYYY, YYYY-MM or YYYY-MM-DD
  death_date        TEXT,
  is_living         BOOLEAN NOT NULL DEFAULT true,
  birth_place       TEXT NOT NULL DEFAULT '',
  current_location  TEXT NOT NULL DEFAULT '',
  nationality       TEXT NOT NULL DEFAULT '',
  occupation        TEXT NOT NULL DEFAULT '',
  biography         TEXT NOT NULL DEFAULT '',
  notes             TEXT NOT NULL DEFAULT '',
  branch            TEXT NOT NULL DEFAULT '',
  photo_id          UUID REFERENCES photos(id) ON DELETE SET NULL,
  privacy           TEXT NOT NULL DEFAULT 'public'
                    CHECK (privacy IN ('public','limited','private')),
  is_demo           BOOLEAN NOT NULL DEFAULT false,
  version           INTEGER NOT NULL DEFAULT 1,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at        TIMESTAMPTZ,
  merged_into       UUID REFERENCES persons(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS persons_names_idx ON persons (lower(last_name), lower(first_name));

CREATE TABLE IF NOT EXISTS parent_child (
  id          UUID PRIMARY KEY,
  parent_id   UUID NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  child_id    UUID NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  type        TEXT NOT NULL DEFAULT 'biological'
              CHECK (type IN ('biological','adoptive','step','foster','guardian')),
  notes       TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT parent_child_not_self CHECK (parent_id <> child_id),
  CONSTRAINT parent_child_unique UNIQUE (parent_id, child_id)
);
CREATE INDEX IF NOT EXISTS parent_child_child_idx ON parent_child (child_id);

CREATE TABLE IF NOT EXISTS unions (
  id              UUID PRIMARY KEY,
  partner1_id     UUID NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  partner2_id     UUID NOT NULL REFERENCES persons(id) ON DELETE CASCADE,
  status          TEXT NOT NULL DEFAULT 'married'
                  CHECK (status IN ('married','divorced','separated','widowed','partnership','engaged','annulled')),
  marriage_date   TEXT,
  marriage_place  TEXT NOT NULL DEFAULT '',
  end_date        TEXT,
  notes           TEXT NOT NULL DEFAULT '',
  version         INTEGER NOT NULL DEFAULT 1,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT unions_not_self CHECK (partner1_id <> partner2_id)
);
CREATE INDEX IF NOT EXISTS unions_p1_idx ON unions (partner1_id);
CREATE INDEX IF NOT EXISTS unions_p2_idx ON unions (partner2_id);

CREATE TABLE IF NOT EXISTS events (
  id          UUID PRIMARY KEY,
  person_id   UUID REFERENCES persons(id) ON DELETE CASCADE,
  type        TEXT NOT NULL DEFAULT 'milestone'
              CHECK (type IN ('migration','milestone','education','career','residence','other')),
  title       TEXT NOT NULL,
  event_date  TEXT,
  place       TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  is_demo     BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id             UUID PRIMARY KEY,
  email          TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  display_name   TEXT NOT NULL DEFAULT '',
  role           TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('viewer','editor','admin')),
  is_active      BOOLEAN NOT NULL DEFAULT true,
  person_id      UUID REFERENCES persons(id) ON DELETE SET NULL,
  failed_logins  INTEGER NOT NULL DEFAULT 0,
  locked_until   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at  TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_agent  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS change_log (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  user_email  TEXT NOT NULL DEFAULT '',
  entity      TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  action      TEXT NOT NULL,
  before      JSONB,
  after       JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS change_log_entity_idx ON change_log (entity, entity_id);

CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  JSONB NOT NULL
);
