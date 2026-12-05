import { NextResponse } from "next/server";
import { listProperties } from "@/lib/d1/properties";

/**
 * Published properties, for the browser.
 *
 * The properties page filters and sorts on the client, so this returns the
 * full published set in one response. The D1 API token is server-only and
 * never reaches the browser — unlike the Supabase anon key this replaces.
 */

export const runtime = "nodejs";
export const revalidate = 60;

export async function GET() {
  try {
    const properties = await listProperties({ sort: "newest" });
    return NextResponse.json(
      { properties },
      {
        headers: {
          "Cache-Control": "public, s-maxage=60, stale-while-revalidate=600",
        },
      }
    );
  } catch (error) {
    console.error("Failed to list properties", error);
    return NextResponse.json(
      { properties: [], error: "Could not load properties" },
      { status: 502 }
    );
  }
}
