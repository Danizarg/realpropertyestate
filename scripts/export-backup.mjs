#!/usr/bin/env node
/**
 * Full backup of everything the site holds on Cloudflare, to a local folder.
 *
 *   node scripts/export-backup.mjs <destination-folder> [--data-only]
 *
 * Produces:
 *   <dest>/data/properties.json          every row, with its images
 *   <dest>/data/contact_submissions.json
 *   <dest>/data/site_settings.json
 *   <dest>/data/schema.sql               a copy of the live schema
 *   <dest>/data/restore.sql              INSERTs that rebuild the database
 *   <dest>/files/<r2 key>                every R2 object, original bytes
 *   <dest>/MANIFEST.json                 counts, sizes and a per-file index
 *
 * This runs entirely against the APIs with the credentials in .env.local, so
 * it works regardless of how full the account's storage is — reads are never
 * blocked by a storage limit. Re-running it skips files already present with
 * a matching size, so an interrupted backup resumes.
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import {
  S3Client,
  GetObjectCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";

const DEST = process.argv[2];
const DATA_ONLY = process.argv.includes("--data-only");

if (!DEST) {
  console.error("usage: node scripts/export-backup.mjs <destination> [--data-only]");
  process.exit(2);
}

// ---------------------------------------------------------------- environment

const envPath = path.resolve(process.cwd(), ".env.local");
const env = { ...process.env };
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (m && !env[m[1]]) env[m[1]] = m[2].trim();
  }
}

const ACCOUNT_ID = env.CLOUDFLARE_ACCOUNT_ID || env.R2_ACCOUNT_ID;
const API_TOKEN = env.CLOUDFLARE_API_TOKEN;
const DATABASE_ID = env.CLOUDFLARE_D1_DATABASE_ID;
const BUCKET = env.R2_BUCKET || "property-images";

function require_(name, value) {
  if (!value) {
    console.error(`Missing ${name}. Add it to .env.local.`);
    process.exit(2);
  }
  return value;
}

require_("CLOUDFLARE_ACCOUNT_ID or R2_ACCOUNT_ID", ACCOUNT_ID);
require_("CLOUDFLARE_API_TOKEN", API_TOKEN);
require_("CLOUDFLARE_D1_DATABASE_ID", DATABASE_ID);

// ------------------------------------------------------------------------ D1

async function d1(sql, params = []) {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${API_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sql, params }),
    }
  );
  const body = await res.json();
  if (!res.ok || !body.success) {
    const detail =
      body.errors?.map((e) => `${e.code}: ${e.message}`).join("; ") ||
      `HTTP ${res.status}`;
    throw new Error(`D1 query failed — ${detail}\n  ${sql}`);
  }
  return body.result?.[0]?.results ?? [];
}

// ------------------------------------------------------------------- SQL dump

function sqlLiteral(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  return "'" + String(v).replace(/'/g, "''") + "'";
}

function insertsFor(table, rows) {
  if (rows.length === 0) return `-- ${table}: no rows\n`;
  const cols = Object.keys(rows[0]);
  const lines = [`-- ${table}: ${rows.length} rows`];
  for (const row of rows) {
    const values = cols.map((c) => sqlLiteral(row[c])).join(", ");
    lines.push(
      `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${values});`
    );
  }
  return lines.join("\n") + "\n";
}

// ------------------------------------------------------------------------ run

const dataDir = path.join(DEST, "data");
const filesDir = path.join(DEST, "files");
fs.mkdirSync(dataDir, { recursive: true });
if (!DATA_ONLY) fs.mkdirSync(filesDir, { recursive: true });

console.log("Reading the database...");

const properties = await d1("SELECT * FROM properties ORDER BY slug");
const images = await d1(
  "SELECT * FROM property_images ORDER BY property_id, sort_order"
);
const submissions = await d1(
  "SELECT * FROM contact_submissions ORDER BY created_at"
);
const settings = await d1("SELECT * FROM site_settings ORDER BY key");

// A human-readable view: each property with its images nested.
const byProperty = new Map(properties.map((p) => [p.id, { ...p, images: [] }]));
for (const img of images) byProperty.get(img.property_id)?.images.push(img);

fs.writeFileSync(
  path.join(dataDir, "properties.json"),
  JSON.stringify([...byProperty.values()], null, 2)
);
fs.writeFileSync(
  path.join(dataDir, "contact_submissions.json"),
  JSON.stringify(submissions, null, 2)
);
fs.writeFileSync(
  path.join(dataDir, "site_settings.json"),
  JSON.stringify(settings, null, 2)
);

const schemaSrc = path.resolve(process.cwd(), "cloudflare/schema.sql");
if (fs.existsSync(schemaSrc)) {
  fs.copyFileSync(schemaSrc, path.join(dataDir, "schema.sql"));
}

fs.writeFileSync(
  path.join(dataDir, "restore.sql"),
  [
    "-- Rebuilds the database from this backup.",
    "-- Apply schema.sql first, then this file.",
    "PRAGMA foreign_keys = OFF;",
    "",
    insertsFor("properties", properties),
    insertsFor("property_images", images),
    insertsFor("contact_submissions", submissions),
    insertsFor("site_settings", settings),
    "PRAGMA foreign_keys = ON;",
    "",
  ].join("\n")
);

console.log(
  `  ${properties.length} properties, ${images.length} images, ` +
    `${submissions.length} enquiries, ${settings.length} settings`
);

const manifest = {
  takenAt: new Date().toISOString(),
  bucket: BUCKET,
  counts: {
    properties: properties.length,
    property_images: images.length,
    contact_submissions: submissions.length,
    site_settings: settings.length,
  },
  files: [],
  totalBytes: 0,
};

if (!DATA_ONLY) {
  const s3 = new S3Client({
    region: "auto",
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: require_("R2_ACCESS_KEY_ID", env.R2_ACCESS_KEY_ID),
      secretAccessKey: require_(
        "R2_SECRET_ACCESS_KEY",
        env.R2_SECRET_ACCESS_KEY
      ),
    },
  });

  console.log("Listing R2 objects...");
  const objects = [];
  let token;
  do {
    const r = await s3.send(
      new ListObjectsV2Command({ Bucket: BUCKET, ContinuationToken: token })
    );
    for (const o of r.Contents ?? []) {
      if (o.Key) objects.push({ key: o.Key, size: o.Size ?? 0 });
    }
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);

  console.log(`  ${objects.length} objects to download`);

  let done = 0;
  let downloaded = 0;
  let resumed = 0;
  const failures = [];

  async function fetchOne(obj) {
    const target = path.join(filesDir, ...obj.key.split("/"));
    try {
      if (fs.existsSync(target) && fs.statSync(target).size === obj.size) {
        resumed++;
      } else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        const r = await s3.send(
          new GetObjectCommand({ Bucket: BUCKET, Key: obj.key })
        );
        fs.writeFileSync(target, Buffer.from(await r.Body.transformToByteArray()));
        downloaded++;
      }
      manifest.files.push({ key: obj.key, bytes: obj.size });
      manifest.totalBytes += obj.size;
    } catch (e) {
      failures.push(`${obj.key}: ${e.message}`);
    }
    if (++done % 200 === 0) console.log(`  ${done}/${objects.length}`);
  }

  let index = 0;
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      while (index < objects.length) await fetchOne(objects[index++]);
    })
  );

  console.log(
    `  downloaded ${downloaded}, already present ${resumed}, failed ${failures.length}`
  );
  if (failures.length) {
    manifest.failures = failures;
    failures.slice(0, 20).forEach((f) => console.log("    " + f));
  }
}

fs.writeFileSync(
  path.join(DEST, "MANIFEST.json"),
  JSON.stringify(manifest, null, 2)
);

const mb = (manifest.totalBytes / 1024 / 1024).toFixed(1);
console.log(`\nBackup written to ${path.resolve(DEST)}`);
console.log(`  data : ${dataDir}`);
if (!DATA_ONLY) console.log(`  files: ${filesDir}  (${manifest.files.length} objects, ${mb} MB)`);
process.exit(manifest.failures?.length ? 1 : 0);
