-- Cloudflare D1 (SQLite) schema for Real Property Estate.
-- Ported from the previous Postgres schema. Differences from Postgres:
--   * uuid -> TEXT (ids generated in application code)
--   * timestamptz -> TEXT holding an ISO-8601 UTC string
--   * boolean -> INTEGER 0/1
--   * text[] features -> TEXT holding a JSON array
--   * jsonb value -> TEXT holding JSON

CREATE TABLE IF NOT EXISTS properties (
  id                TEXT PRIMARY KEY,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),

  name              TEXT NOT NULL,
  slug              TEXT NOT NULL UNIQUE,

  short_description TEXT NOT NULL DEFAULT '',
  long_description  TEXT,

  price             REAL,
  price_label       TEXT NOT NULL DEFAULT 'Price on application',

  location          TEXT NOT NULL DEFAULT '',
  address           TEXT,

  bedrooms          INTEGER,
  bathrooms         REAL,

  internal_area     TEXT,
  plot_size         TEXT,
  outdoor_space     TEXT,

  property_type     TEXT,
  listing_type      TEXT,

  status            TEXT NOT NULL DEFAULT 'Available',
  pets              TEXT,

  instagram_url     TEXT,
  tiktok_url        TEXT,

  features          TEXT NOT NULL DEFAULT '[]',   -- JSON array of strings
  published         INTEGER NOT NULL DEFAULT 0,
  featured          INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_properties_published ON properties(published);
CREATE INDEX IF NOT EXISTS idx_properties_featured  ON properties(featured);
CREATE INDEX IF NOT EXISTS idx_properties_price     ON properties(price);
CREATE INDEX IF NOT EXISTS idx_properties_location  ON properties(location);

CREATE TABLE IF NOT EXISTS property_images (
  id           TEXT PRIMARY KEY,
  property_id  TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  url          TEXT NOT NULL,          -- site-relative, e.g. /img/properties/<slug>/photos/01.jpg
  storage_path TEXT NOT NULL,          -- R2 object key
  alt          TEXT,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  is_cover     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_images_property ON property_images(property_id, sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS idx_images_path ON property_images(storage_path);

CREATE TABLE IF NOT EXISTS contact_submissions (
  id           TEXT PRIMARY KEY,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  name         TEXT NOT NULL,
  email        TEXT NOT NULL,
  phone        TEXT,
  interest     TEXT,
  message      TEXT NOT NULL,
  property_id  TEXT REFERENCES properties(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS site_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,            -- JSON
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
