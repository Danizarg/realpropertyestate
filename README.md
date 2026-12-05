# Real Property Estate

Luxury real estate website for Marbella, Spain. Built with Next.js 16, TypeScript, Tailwind CSS v4, and Cloudflare (D1 + R2).

## How the data is stored

| Thing | Where | Notes |
|---|---|---|
| Listings, enquiries, settings | **Cloudflare D1** (SQLite) | Reached over the D1 HTTP REST API, because the site runs on Vercel rather than Cloudflare Workers |
| Photos and floorplans | **Cloudflare R2** | Private bucket; images are served through this site's own `/img/...` route |
| Owner login | A signed cookie | One account, password only. No auth provider |

The bucket deliberately has **no custom domain**. Pointing one at R2 would have required moving the domain's nameservers to Cloudflare, which risked the client's email. Serving photos through `/img/...` avoids that entirely and lets Vercel's CDN cache them, so R2 is hit roughly once per image per edge location.

> This project previously used Supabase. It was migrated away in December 2026 after the Supabase account hit a storage limit that blocked **reads as well as writes**, leaving no way to export the data without paying. Nothing Supabase remains.

---

## Setup

### 1. Configure environment variables

Copy `.env.example` to `.env.local` and fill in your values:

```bash
cp .env.example .env.local
```

The two Cloudflare credentials are **different things** and are easy to confuse:

| Variable | Where it comes from |
|---|---|
| `CLOUDFLARE_API_TOKEN` | My Profile → API Tokens → Create Token → Account → **D1** → Edit |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | R2 → Manage API Tokens (S3-compatible keys) |
| `CLOUDFLARE_D1_DATABASE_ID` | Shown when the database is created, or in the D1 dashboard |
| `OWNER_PASSWORD` | Whatever you choose — this is the dashboard login |
| `AUTH_SECRET` | 32+ random characters; signs the session cookie |

### 2. Create the database and apply the schema

Create a D1 database named `realpropertyestate`, then run the contents of
`cloudflare/schema.sql` against it (D1 dashboard → Console, or `wrangler d1 execute`).

### 3. Create the R2 bucket

Create a bucket named `property-images`. Leave it **private** — the site proxies it.

### 4. Install dependencies

```bash
npm install
```

---

## Development

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Without Cloudflare credentials the public pages fall back to seed data, so the
site still renders; the dashboard will refuse to open.

---

## Backing up everything

Reads are never blocked by a storage limit on Cloudflare, so this always works:

```bash
node scripts/export-backup.mjs D:\backup
node scripts/export-backup.mjs D:\backup --data-only   # database only, seconds
```

It writes every row, every photo, a `restore.sql` that rebuilds the database
from nothing, and a `MANIFEST.json` to check against. Re-running resumes.

---

## Build

```bash
npm run build
npm start
```

---

## Deployment (Vercel)

1. Push your code to GitHub.
2. Go to [vercel.com](https://vercel.com) → New Project → import your repo.
3. Add all environment variables from `.env.local` in the Vercel project settings.
4. Deploy.

---

## Custom Domain (GoDaddy → Vercel)

After deploying to Vercel:

1. In Vercel → Project Settings → Domains, add your custom domain (currently `realpropertyestate.online`).
2. Vercel will give you DNS records to add.
3. In GoDaddy → DNS Management for your domain:
   - Add an **A record**: `@` → Vercel's IP (shown in Vercel dashboard, typically `76.76.21.21`)
   - Add a **CNAME record**: `www` → `cname.vercel-dns.com`
4. Wait for DNS propagation (up to 48 hours, usually much faster).

---

## Pages

| Route | Description |
|---|---|
| `/` | Homepage with hero, featured properties, positioning |
| `/properties` | Full catalogue with filters |
| `/properties/[slug]` | Property detail with gallery, specs, enquiry form |
| `/about` | Company editorial page |
| `/contact` | Contact form + company info |
| `/login` | Owner login |
| `/dashboard` | Owner property management |
| `/dashboard/properties/new` | Add new property |
| `/dashboard/properties/[id]/edit` | Edit property + manage images |
| `/dashboard/settings` | Homepage cover image/video, overlay text and button |
| `/img/[...key]` | Serves an R2 object through the site, CDN-cached |
| `/api/properties` | Published listings as JSON, for the filter page |

---

## Conventions that imports must follow

Anything writing listings into D1 has to match what the site expects:

| Thing | Convention |
|---|---|
| Photo key in R2 | `properties/<slug>/photos/001.jpg` |
| Floorplan key | `properties/<slug>/floorplans/001.jpg` |
| `property_images.url` | `/img/<storage key>` |
| `sort_order` | 0-based for photos; floorplans start at 1000 so they sort last |
| `is_cover` | `1` on exactly one photo per property |
| Booleans | SQLite integers `0`/`1` — **not** `true`/`false` |
| `features` | A JSON array stored as TEXT |
| `price` | Numeric. European formatting means `€2.995.000` is `2995000` — dots are thousands separators, not decimal points |
