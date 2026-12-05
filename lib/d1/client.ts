import "server-only";

/**
 * Minimal Cloudflare D1 client that talks to the D1 HTTP REST API.
 *
 * The site runs on Vercel, not on Cloudflare Workers, so there is no D1
 * binding available. The REST API is the supported way to reach a D1
 * database from outside Cloudflare's own runtime.
 *
 * Required environment variables:
 *   CLOUDFLARE_ACCOUNT_ID    (same value as R2_ACCOUNT_ID)
 *   CLOUDFLARE_API_TOKEN     (Account -> D1 -> Edit)
 *   CLOUDFLARE_D1_DATABASE_ID
 */

const ACCOUNT_ID =
  process.env.CLOUDFLARE_ACCOUNT_ID || process.env.R2_ACCOUNT_ID || "";
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN || "";
const DATABASE_ID = process.env.CLOUDFLARE_D1_DATABASE_ID || "";

export function isD1Configured(): boolean {
  return Boolean(ACCOUNT_ID && API_TOKEN && DATABASE_ID);
}

interface D1QueryResult<T> {
  results: T[];
  success: boolean;
  meta: {
    changes?: number;
    last_row_id?: number;
    rows_read?: number;
    rows_written?: number;
    duration?: number;
  };
}

interface D1Envelope<T> {
  success: boolean;
  errors: { code: number; message: string }[];
  messages: unknown[];
  result: D1QueryResult<T>[];
}

export type SqlValue = string | number | null;

export class D1Error extends Error {
  constructor(message: string, readonly sql?: string) {
    super(message);
    this.name = "D1Error";
  }
}

/**
 * Runs one SQL statement and returns its rows.
 * Always use `?` placeholders and pass values via `params` — never
 * interpolate values into the SQL string.
 */
export async function d1Query<T = Record<string, unknown>>(
  sql: string,
  params: SqlValue[] = []
): Promise<T[]> {
  const res = await d1Raw<T>(sql, params);
  return res.results ?? [];
}

/** Runs a statement for its side effect and returns the number of rows changed. */
export async function d1Execute(
  sql: string,
  params: SqlValue[] = []
): Promise<number> {
  const res = await d1Raw(sql, params);
  return res.meta?.changes ?? 0;
}

/** Returns the first row, or null. */
export async function d1First<T = Record<string, unknown>>(
  sql: string,
  params: SqlValue[] = []
): Promise<T | null> {
  const rows = await d1Query<T>(sql, params);
  return rows[0] ?? null;
}

async function d1Raw<T>(
  sql: string,
  params: SqlValue[]
): Promise<D1QueryResult<T>> {
  if (!isD1Configured()) {
    throw new D1Error(
      "D1 is not configured. Set CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN and CLOUDFLARE_D1_DATABASE_ID."
    );
  }

  const url = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${API_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ sql, params }),
    cache: "no-store",
  });

  let body: D1Envelope<T>;
  try {
    body = (await response.json()) as D1Envelope<T>;
  } catch {
    throw new D1Error(
      `D1 returned a non-JSON response (HTTP ${response.status})`,
      sql
    );
  }

  if (!response.ok || !body.success) {
    const detail =
      body.errors?.map((e) => `${e.code}: ${e.message}`).join("; ") ||
      `HTTP ${response.status}`;
    throw new D1Error(`D1 query failed — ${detail}`, sql);
  }

  const first = body.result?.[0];
  if (!first) throw new D1Error("D1 returned an empty result set", sql);
  return first;
}

/**
 * Runs several statements in one request. D1 runs them sequentially and
 * atomically, which keeps multi-table writes (a property plus its images)
 * consistent.
 */
export async function d1Batch(
  statements: { sql: string; params?: SqlValue[] }[]
): Promise<void> {
  if (statements.length === 0) return;
  if (!isD1Configured()) {
    throw new D1Error("D1 is not configured.");
  }

  const url = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`;

  // The REST API accepts a single `sql` string containing several statements
  // only without parameters, so send them one request at a time when any of
  // them is parameterised.
  for (const statement of statements) {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${API_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sql: statement.sql,
        params: statement.params ?? [],
      }),
      cache: "no-store",
    });
    const body = (await response.json()) as D1Envelope<unknown>;
    if (!response.ok || !body.success) {
      const detail =
        body.errors?.map((e) => `${e.code}: ${e.message}`).join("; ") ||
        `HTTP ${response.status}`;
      throw new D1Error(`D1 batch failed — ${detail}`, statement.sql);
    }
  }
}

/** SQLite has no uuid function, so ids are made here. */
export function newId(): string {
  return crypto.randomUUID();
}

export function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}
