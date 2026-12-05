import { NextRequest } from "next/server";
import { getObject, contentTypeFor, isR2Configured } from "@/lib/r2/client";

/**
 * Serves an R2 object through the site.
 *
 * The R2 bucket has no public custom domain (that would require moving the
 * domain's nameservers to Cloudflare), so images are proxied here instead.
 * Vercel's CDN caches the response, so R2 is hit once per object per edge
 * location rather than once per visitor — which keeps the free Class B
 * operation allowance comfortable.
 */

export const runtime = "nodejs";
// Objects are content-addressed by key and never overwritten in place, so a
// long cache is safe.
export const revalidate = 31536000;

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ key: string[] }> }
) {
  if (!isR2Configured()) {
    return new Response("Image storage is not configured", { status: 503 });
  }

  const { key: segments } = await context.params;
  const key = segments.map(decodeURIComponent).join("/");

  // Reject traversal and absolute keys outright.
  if (!key || key.includes("..") || key.startsWith("/")) {
    return new Response("Bad request", { status: 400 });
  }

  try {
    const object = await getObject(key);
    if (!object.Body) {
      return new Response("Not found", { status: 404 });
    }

    const body = object.Body.transformToWebStream();

    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": object.ContentType || contentTypeFor(key),
        "Cache-Control": "public, max-age=31536000, immutable",
        ...(object.ContentLength
          ? { "Content-Length": String(object.ContentLength) }
          : {}),
        ...(object.ETag ? { ETag: object.ETag } : {}),
      },
    });
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === "NoSuchKey" || name === "NotFound") {
      return new Response("Not found", { status: 404 });
    }
    console.error("R2 proxy failed for", key, error);
    return new Response("Image unavailable", { status: 502 });
  }
}
