"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth/owner";
import {
  uploadObject,
  deleteObject,
  publicUrlFor,
  contentTypeFor,
} from "@/lib/r2/client";
import {
  addPropertyImage,
  deletePropertyImage,
  setCoverImage,
  setImageOrder,
  deleteProperty,
  getPropertyById,
  getPropertyBySlug,
  createProperty,
  updateProperty,
  listProperties,
  type PropertyInput,
} from "@/lib/d1/properties";
import {
  saveHomepageCoverSettings,
  saveAboutVideoSettings,
} from "@/lib/d1/settings";
import type { HomepageCoverSettings, AboutVideoSettings } from "@/lib/types";

/**
 * Every write the dashboard performs.
 *
 * D1 and R2 have no row-level security — the credentials are all-powerful
 * server-side keys. So every action here begins with requireOwner(); a
 * server action is a public POST endpoint and must authorise itself.
 */

const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_VIDEO_SIZE = 50 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/webm"];

function extensionFor(file: File): string {
  const fromName = file.name.includes(".")
    ? file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase()
    : "";
  if (/^[a-z0-9]{1,5}$/.test(fromName)) return fromName;
  return file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
}

/** A storage key that cannot collide and cannot escape its folder. */
function uniqueKey(folder: string, file: File): string {
  const stamp = Date.now();
  const random = Math.random().toString(36).slice(2, 10);
  return `${folder}/${stamp}-${random}.${extensionFor(file)}`;
}

function assertImage(file: File) {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error(`${file.name} is not a JPG, PNG or WEBP image.`);
  }
  if (file.size > MAX_IMAGE_SIZE) {
    throw new Error(`${file.name} is larger than 10MB.`);
  }
}

// ------------------------------------------------------------ property media

export interface UploadedImage {
  id: string;
  url: string;
  storage_path: string;
  sort_order: number;
  is_cover: boolean;
}

/** Uploads one image for a property and records it. */
export async function uploadPropertyImageAction(
  propertyId: string,
  formData: FormData
): Promise<UploadedImage> {
  await requireOwner();

  const file = formData.get("file");
  if (!(file instanceof File)) throw new Error("No file was received.");
  assertImage(file);

  const property = await getPropertyById(propertyId);
  if (!property) throw new Error("That property no longer exists.");

  const existing = property.property_images ?? [];
  const sortOrder = existing.length;
  const isCover = existing.length === 0;

  const key = uniqueKey(`properties/${property.slug}/uploads`, file);
  const bytes = Buffer.from(await file.arrayBuffer());
  await uploadObject(key, bytes, file.type || contentTypeFor(key));

  const url = publicUrlFor(key);
  const id = await addPropertyImage({
    property_id: propertyId,
    url,
    storage_path: key,
    alt: file.name.replace(/\.[^.]+$/, ""),
    sort_order: sortOrder,
    is_cover: isCover,
  });

  revalidatePath(`/properties/${property.slug}`);
  revalidatePath("/dashboard");

  return { id, url, storage_path: key, sort_order: sortOrder, is_cover: isCover };
}

/** Removes an image from the database and from R2. */
export async function deletePropertyImageAction(imageId: string): Promise<void> {
  await requireOwner();

  const storagePath = await deletePropertyImage(imageId);
  if (storagePath) {
    try {
      await deleteObject(storagePath);
    } catch (error) {
      // The row is already gone; a stranded object is harmless and is
      // reported by the orphan check in the backup script.
      console.error("Could not delete R2 object", storagePath, error);
    }
  }

  revalidatePath("/dashboard");
}

export async function reorderImagesAction(
  updates: { id: string; sort_order: number }[]
): Promise<void> {
  await requireOwner();
  await setImageOrder(updates);
  revalidatePath("/dashboard");
}

export async function setCoverImageAction(
  propertyId: string,
  imageId: string
): Promise<void> {
  await requireOwner();
  await setCoverImage(propertyId, imageId);
  revalidatePath("/dashboard");
  revalidatePath("/properties");
  revalidatePath("/");
}

/** Deletes a property, its image rows and all of its R2 objects. */
export async function deletePropertyAction(propertyId: string): Promise<void> {
  await requireOwner();

  const property = await getPropertyById(propertyId);
  if (!property) return;

  const keys = (property.property_images ?? []).map((i) => i.storage_path);

  // Remove the rows first — a half-deleted property is worse than a few
  // stranded objects.
  await deleteProperty(propertyId);

  for (const key of keys) {
    try {
      await deleteObject(key);
    } catch (error) {
      console.error("Could not delete R2 object", key, error);
    }
  }

  revalidatePath("/dashboard");
  revalidatePath("/properties");
  revalidatePath("/");
}

// ------------------------------------------------------------ property saves

/** Creates a property and returns its new id. */
export async function createPropertyAction(
  input: PropertyInput
): Promise<string> {
  await requireOwner();

  if (!input.name || !input.slug) {
    throw new Error("A name and a slug are required.");
  }

  const clash = await getPropertyBySlug(input.slug, { includeUnpublished: true });
  if (clash) throw new Error(`The slug "${input.slug}" is already in use.`);

  const id = await createProperty(input);

  revalidatePath("/dashboard");
  revalidatePath("/properties");
  revalidatePath("/");
  return id;
}

export async function updatePropertyAction(
  id: string,
  input: PropertyInput
): Promise<void> {
  await requireOwner();

  if (input.slug) {
    const clash = await getPropertyBySlug(input.slug, { includeUnpublished: true });
    if (clash && clash.id !== id) {
      throw new Error(`The slug "${input.slug}" is already in use.`);
    }
  }

  await updateProperty(id, input);

  revalidatePath("/dashboard");
  revalidatePath("/properties");
  revalidatePath("/");
  if (input.slug) revalidatePath(`/properties/${input.slug}`);
}

/** Every slug already in use, so the bulk importer can flag duplicates. */
export async function listExistingSlugsAction(): Promise<string[]> {
  await requireOwner();
  const all = await listProperties({ includeUnpublished: true });
  return all.map((p) => p.slug);
}

// ---------------------------------------------------------------- site media

export interface UploadedMedia {
  url: string;
  storagePath: string;
}

export async function uploadSiteMediaAction(
  formData: FormData
): Promise<UploadedMedia> {
  await requireOwner();

  const file = formData.get("file");
  const mediaType = String(formData.get("mediaType") ?? "image");
  const folder = String(formData.get("folder") ?? "site");

  if (!(file instanceof File)) throw new Error("No file was received.");
  if (!/^[a-z0-9-]+$/i.test(folder)) throw new Error("Invalid folder.");

  if (mediaType === "video") {
    if (!ALLOWED_VIDEO_TYPES.includes(file.type)) {
      throw new Error(`${file.name} is not an MP4 or WEBM video.`);
    }
    if (file.size > MAX_VIDEO_SIZE) {
      throw new Error(`${file.name} is larger than 50MB.`);
    }
  } else {
    assertImage(file);
  }

  const key = uniqueKey(`site-media/${folder}`, file);
  const bytes = Buffer.from(await file.arrayBuffer());
  await uploadObject(key, bytes, file.type || contentTypeFor(key));

  return { url: publicUrlFor(key), storagePath: key };
}

export async function deleteSiteMediaAction(storagePath: string): Promise<void> {
  await requireOwner();
  if (!storagePath.startsWith("site-media/")) return;
  try {
    await deleteObject(storagePath);
  } catch (error) {
    console.error("Could not delete R2 object", storagePath, error);
  }
}

// ------------------------------------------------------------------ settings

export async function saveHomepageCoverAction(
  settings: HomepageCoverSettings
): Promise<void> {
  await requireOwner();
  await saveHomepageCoverSettings(settings);
  revalidatePath("/");
}

export async function saveAboutVideoAction(
  settings: AboutVideoSettings
): Promise<void> {
  await requireOwner();
  await saveAboutVideoSettings(settings);
  revalidatePath("/");
  revalidatePath("/about");
}
