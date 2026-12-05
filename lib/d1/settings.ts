import "server-only";
import { d1First, d1Execute, nowIso, isD1Configured } from "./client";
import type { HomepageCoverSettings, AboutVideoSettings } from "@/lib/types";
import {
  HOMEPAGE_COVER_KEY,
  DEFAULT_HOMEPAGE_COVER,
  ABOUT_VIDEO_KEY,
  DEFAULT_ABOUT_VIDEO,
} from "@/lib/settings-constants";

export {
  HOMEPAGE_COVER_KEY,
  DEFAULT_HOMEPAGE_COVER,
  ABOUT_VIDEO_KEY,
  DEFAULT_ABOUT_VIDEO,
};

/**
 * site_settings reads and writes. Every getter falls back to its default, so
 * the public site renders even before any setting has been saved and even if
 * D1 is unreachable.
 */

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  if (!isD1Configured()) return fallback;
  try {
    const row = await d1First<{ value: string }>(
      `SELECT value FROM site_settings WHERE key = ?`,
      [key]
    );
    if (!row?.value) return fallback;
    const parsed = JSON.parse(row.value) as Partial<T>;
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

async function writeSetting(key: string, value: unknown): Promise<void> {
  await d1Execute(
    `INSERT INTO site_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, JSON.stringify(value), nowIso()]
  );
}

export function getHomepageCoverSettings(): Promise<HomepageCoverSettings> {
  return readSetting(HOMEPAGE_COVER_KEY, DEFAULT_HOMEPAGE_COVER);
}

export function saveHomepageCoverSettings(
  value: HomepageCoverSettings
): Promise<void> {
  return writeSetting(HOMEPAGE_COVER_KEY, value);
}

export function getAboutVideoSettings(): Promise<AboutVideoSettings> {
  return readSetting(ABOUT_VIDEO_KEY, DEFAULT_ABOUT_VIDEO);
}

export function saveAboutVideoSettings(
  value: AboutVideoSettings
): Promise<void> {
  return writeSetting(ABOUT_VIDEO_KEY, value);
}
