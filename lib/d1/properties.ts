import "server-only";
import { d1Query, d1First, d1Execute, newId, nowIso, isD1Configured } from "./client";
import type { Property, PropertyImage } from "@/lib/types";

/**
 * Property reads and writes against D1.
 *
 * SQLite has no booleans or arrays, so rows are mapped on the way in and out:
 *   published / featured / is_cover  INTEGER 0|1  <->  boolean
 *   features                         TEXT (JSON)  <->  string[]
 */

type PropertyRow = Omit<Property, "features" | "published" | "featured" | "property_images"> & {
  features: string | null;
  published: number;
  featured: number;
};

type ImageRow = Omit<PropertyImage, "is_cover"> & { is_cover: number };

function toProperty(row: PropertyRow): Property {
  let features: string[] = [];
  if (row.features) {
    try {
      const parsed = JSON.parse(row.features);
      if (Array.isArray(parsed)) features = parsed.map(String);
    } catch {
      features = [];
    }
  }
  return {
    ...row,
    features,
    published: row.published === 1,
    featured: row.featured === 1,
  };
}

function toImage(row: ImageRow): PropertyImage {
  return { ...row, is_cover: row.is_cover === 1 };
}

/**
 * Attaches each property's images, in batched queries rather than N.
 *
 * coverOnly fetches just the cover row per property. The listing page renders
 * one thumbnail per card, and sending every gallery row instead puts the whole
 * library in the response — ~3.9 MB at 207 properties, against Vercel's 4.5 MB
 * limit, growing with each property the owner adds.
 */
async function withImages(
  properties: Property[],
  opts: { coverOnly?: boolean } = {}
): Promise<Property[]> {
  if (properties.length === 0) return properties;

  // D1 caps a statement at 100 bound variables, so the ids are queried in
  // batches instead of one IN (...). With 200+ properties a single query fails
  // with "too many SQL variables" and the page falls back to the seed data.
  const BATCH = 80;
  const ids = properties.map((p) => p.id);
  const rows: ImageRow[] = [];
  for (let i = 0; i < ids.length; i += BATCH) {
    const batch = ids.slice(i, i + BATCH);
    const placeholders = batch.map(() => "?").join(", ");
    const chunk = await d1Query<ImageRow>(
      `SELECT * FROM property_images
       WHERE property_id IN (${placeholders})${opts.coverOnly ? " AND is_cover = 1" : ""}
       ORDER BY property_id, is_cover DESC, sort_order`,
      batch
    );
    rows.push(...chunk);
  }

  const grouped = new Map<string, PropertyImage[]>();
  for (const row of rows) {
    const list = grouped.get(row.property_id) ?? [];
    list.push(toImage(row));
    grouped.set(row.property_id, list);
  }

  return properties.map((p) => ({ ...p, property_images: grouped.get(p.id) ?? [] }));
}

export interface PropertyFilters {
  location?: string;
  propertyType?: string;
  listingType?: string;
  pets?: string;
  bedrooms?: number;
  minPrice?: number;
  maxPrice?: number;
  sort?: "newest" | "price-asc" | "price-desc";
  /** Fetch only each property's cover image — enough for a card grid. */
  coverOnly?: boolean;
  includeUnpublished?: boolean;
  limit?: number;
}

export async function listProperties(
  filters: PropertyFilters = {}
): Promise<Property[]> {
  if (!isD1Configured()) return [];

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (!filters.includeUnpublished) where.push("published = 1");
  if (filters.location) { where.push("location = ?"); params.push(filters.location); }
  if (filters.propertyType) { where.push("property_type = ?"); params.push(filters.propertyType); }
  if (filters.listingType) { where.push("listing_type = ?"); params.push(filters.listingType); }
  if (filters.pets) { where.push("pets = ?"); params.push(filters.pets); }
  if (filters.bedrooms != null) { where.push("bedrooms >= ?"); params.push(filters.bedrooms); }
  // A null price means "price on application" — such a listing is excluded
  // whenever the visitor has set a price bound, since it cannot satisfy one.
  if (filters.minPrice != null) { where.push("price IS NOT NULL AND price >= ?"); params.push(filters.minPrice); }
  if (filters.maxPrice != null) { where.push("price IS NOT NULL AND price <= ?"); params.push(filters.maxPrice); }

  const order =
    filters.sort === "price-asc"
      ? "price IS NULL, price ASC"
      : filters.sort === "price-desc"
        ? "price IS NULL, price DESC"
        : "created_at DESC";

  const sql =
    `SELECT * FROM properties` +
    (where.length ? ` WHERE ${where.join(" AND ")}` : "") +
    ` ORDER BY ${order}` +
    (filters.limit ? ` LIMIT ${Math.max(1, Math.floor(filters.limit))}` : "");

  const rows = await d1Query<PropertyRow>(sql, params);
  return withImages(rows.map(toProperty), { coverOnly: filters.coverOnly });
}

export async function getFeaturedProperties(limit = 6): Promise<Property[]> {
  if (!isD1Configured()) return [];
  const rows = await d1Query<PropertyRow>(
    `SELECT * FROM properties
     WHERE published = 1 AND featured = 1
     ORDER BY created_at DESC LIMIT ?`,
    [limit]
  );
  return withImages(rows.map(toProperty));
}

export async function getPropertyBySlug(
  slug: string,
  { includeUnpublished = false } = {}
): Promise<Property | null> {
  if (!isD1Configured()) return null;
  const row = await d1First<PropertyRow>(
    `SELECT * FROM properties WHERE slug = ?` +
      (includeUnpublished ? "" : " AND published = 1"),
    [slug]
  );
  if (!row) return null;
  const [withImgs] = await withImages([toProperty(row)]);
  return withImgs;
}

export async function getPropertyById(id: string): Promise<Property | null> {
  if (!isD1Configured()) return null;
  const row = await d1First<PropertyRow>(
    `SELECT * FROM properties WHERE id = ?`,
    [id]
  );
  if (!row) return null;
  const [withImgs] = await withImages([toProperty(row)]);
  return withImgs;
}

/** The distinct values actually present, used to build the filter dropdowns. */
export async function getFilterOptions(): Promise<{
  locations: string[];
  propertyTypes: string[];
  petOptions: string[];
}> {
  if (!isD1Configured()) {
    return { locations: [], propertyTypes: [], petOptions: [] };
  }

  const rows = await d1Query<{
    location: string | null;
    property_type: string | null;
    pets: string | null;
  }>(
    `SELECT DISTINCT location, property_type, pets
     FROM properties WHERE published = 1`
  );

  const collect = (pick: (r: (typeof rows)[number]) => string | null) =>
    [...new Set(rows.map(pick).filter((v): v is string => Boolean(v && v.trim())))].sort();

  return {
    locations: collect((r) => r.location),
    propertyTypes: collect((r) => r.property_type),
    petOptions: collect((r) => r.pets),
  };
}

// ----------------------------------------------------------------- mutations

export type PropertyInput = Partial<Omit<Property, "id" | "created_at" | "updated_at" | "property_images">>;

const COLUMNS = [
  "name", "slug", "short_description", "long_description",
  "price", "price_label", "location", "address",
  "bedrooms", "bathrooms", "internal_area", "plot_size", "outdoor_space",
  "property_type", "listing_type", "status", "pets",
  "instagram_url", "tiktok_url", "features", "published", "featured",
] as const;

function encode(key: string, value: unknown): string | number | null {
  if (key === "features") return JSON.stringify(Array.isArray(value) ? value : []);
  if (key === "published" || key === "featured") return value ? 1 : 0;
  if (value === undefined || value === "") return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number" || typeof value === "string") return value;
  return value === null ? null : String(value);
}

export async function createProperty(input: PropertyInput): Promise<string> {
  const id = newId();
  const now = nowIso();

  const cols = ["id", "created_at", "updated_at", ...COLUMNS];
  const values: (string | number | null)[] = [id, now, now];
  for (const col of COLUMNS) values.push(encode(col, input[col as keyof PropertyInput]));

  await d1Execute(
    `INSERT INTO properties (${cols.join(", ")})
     VALUES (${cols.map(() => "?").join(", ")})`,
    values
  );
  return id;
}

export async function updateProperty(
  id: string,
  input: PropertyInput
): Promise<void> {
  const sets: string[] = ["updated_at = ?"];
  const values: (string | number | null)[] = [nowIso()];

  for (const col of COLUMNS) {
    if (!(col in input)) continue;
    sets.push(`${col} = ?`);
    values.push(encode(col, input[col as keyof PropertyInput]));
  }

  values.push(id);
  await d1Execute(`UPDATE properties SET ${sets.join(", ")} WHERE id = ?`, values);
}

export async function deleteProperty(id: string): Promise<void> {
  // Images go with it via ON DELETE CASCADE; their R2 objects are removed
  // separately by the caller, which knows the storage paths.
  await d1Execute(`DELETE FROM properties WHERE id = ?`, [id]);
}

// -------------------------------------------------------------------- images

export async function addPropertyImage(image: {
  property_id: string;
  url: string;
  storage_path: string;
  alt?: string | null;
  sort_order?: number;
  is_cover?: boolean;
}): Promise<string> {
  const id = newId();
  await d1Execute(
    `INSERT INTO property_images
       (id, property_id, url, storage_path, alt, sort_order, is_cover, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      image.property_id,
      image.url,
      image.storage_path,
      image.alt ?? null,
      image.sort_order ?? 0,
      image.is_cover ? 1 : 0,
      nowIso(),
    ]
  );
  return id;
}

export async function deletePropertyImage(id: string): Promise<string | null> {
  const row = await d1First<{ storage_path: string }>(
    `SELECT storage_path FROM property_images WHERE id = ?`,
    [id]
  );
  await d1Execute(`DELETE FROM property_images WHERE id = ?`, [id]);
  return row?.storage_path ?? null;
}

export async function setImageOrder(
  updates: { id: string; sort_order: number }[]
): Promise<void> {
  for (const u of updates) {
    await d1Execute(`UPDATE property_images SET sort_order = ? WHERE id = ?`, [
      u.sort_order,
      u.id,
    ]);
  }
}

export async function setCoverImage(
  propertyId: string,
  imageId: string
): Promise<void> {
  await d1Execute(
    `UPDATE property_images SET is_cover = 0 WHERE property_id = ?`,
    [propertyId]
  );
  await d1Execute(`UPDATE property_images SET is_cover = 1 WHERE id = ?`, [
    imageId,
  ]);
}
