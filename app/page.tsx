import Image from "next/image";
import Link from "next/link";
import SiteHeader from "@/components/site/SiteHeader";
import SiteFooter from "@/components/site/SiteFooter";
import PropertyCard from "@/components/properties/PropertyCard";
import { SEED_PROPERTIES } from "@/lib/seed";
import { getHomepageCoverSettings, getAboutVideoSettings } from "@/lib/d1/settings";
import { getFeaturedProperties, listProperties } from "@/lib/d1/properties";
import { getYouTubeEmbedUrl } from "@/lib/utils";
import type { Property } from "@/lib/types";

/**
 * The three homepage cards. If the owner has not marked anything featured
 * yet, fall back to the newest published listings so the section is never
 * empty, and to the seed data only if the database is unreachable.
 */
async function featuredForHomepage(): Promise<Property[]> {
  try {
    const featured = await getFeaturedProperties(3);
    if (featured.length > 0) return featured;

    const newest = await listProperties({ sort: "newest", limit: 3 });
    if (newest.length > 0) return newest;
  } catch (error) {
    console.error("Could not load featured properties", error);
  }
  return SEED_PROPERTIES.filter((p) => p.featured);
}

export default async function HomePage() {
  const featured = await featuredForHomepage();
  const cover = await getHomepageCoverSettings();
  const aboutVideo = await getAboutVideoSettings();
  const aboutVideoEmbedUrl = getYouTubeEmbedUrl(aboutVideo.youtubeUrl);

  return (
    <>
      <SiteHeader />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative min-h-[90vh] flex items-end bg-[#111111] overflow-hidden">
          {/* Background media */}
          <div className="absolute inset-0">
            {cover.mediaType === "video" ? (
              <video
                src={cover.mediaUrl}
                autoPlay
                muted
                loop
                playsInline
                preload="metadata"
                className="w-full h-full object-cover opacity-60"
              />
            ) : (
              <Image
                src={cover.mediaUrl}
                alt={cover.title}
                fill
                priority
                sizes="100vw"
                className="object-cover opacity-60"
              />
            )}
          </div>

          {/* Content */}
          <div className="relative z-10 max-w-7xl mx-auto px-6 lg:px-12 pb-20 pt-32 w-full">
            <div className="max-w-2xl">
              <Image
                src="/logo.png"
                alt="Real Property Estate"
                width={200}
                height={200}
                className="h-24 md:h-28 w-auto mb-8 drop-shadow-xl"
              />
              <p
                className="text-[11px] tracking-[0.2em] uppercase mb-6"
                style={{ color: "#8A8781", fontFamily: "Inter, system-ui, sans-serif" }}
              >
                Marbella, Spain
              </p>
              <h1
                className="font-display text-[72px] md:text-[96px] leading-[0.9] mb-8 text-white"
                style={{ fontFamily: "Cormorant Garamond, Georgia, serif", fontWeight: 300 }}
              >
                {cover.title}
              </h1>
              <p
                className="text-[15px] leading-relaxed mb-10 max-w-lg"
                style={{ color: "rgba(255,255,255,0.7)", fontFamily: "Inter, system-ui, sans-serif" }}
              >
                {cover.subtitle}
              </p>
              <div className="flex flex-wrap gap-4">
                <Link
                  href={cover.buttonLink}
                  className="px-8 py-4 text-[13px] tracking-[0.08em] uppercase text-white transition-opacity hover:opacity-80"
                  style={{ background: "#111111", borderRadius: 4, fontFamily: "Inter, system-ui, sans-serif" }}
                >
                  {cover.buttonText}
                </Link>
                <Link
                  href="/contact"
                  className="px-8 py-4 text-[13px] tracking-[0.08em] uppercase transition-colors hover:bg-white/10"
                  style={{ border: "1px solid rgba(255,255,255,0.3)", color: "white", borderRadius: 4, fontFamily: "Inter, system-ui, sans-serif" }}
                >
                  Private Enquiry
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Featured properties */}
        <section className="max-w-7xl mx-auto px-6 lg:px-12 py-24">
          <div className="flex items-end justify-between mb-14">
            <div>
              <p
                className="text-[11px] tracking-[0.2em] uppercase mb-3"
                style={{ color: "#8A8781", fontFamily: "Inter, system-ui, sans-serif" }}
              >
                Selected residences
              </p>
              <h2
                className="font-display text-5xl md:text-6xl"
                style={{ fontFamily: "Cormorant Garamond, Georgia, serif", color: "#111111", fontWeight: 400 }}
              >
                Featured Properties
              </h2>
            </div>
            <Link
              href="/properties"
              className="hidden md:block text-[13px] tracking-[0.05em] transition-colors hover:text-[#111111]"
              style={{ color: "#8A8781", fontFamily: "Inter, system-ui, sans-serif" }}
            >
              View all →
            </Link>
            <Image
              src="/logo.png"
              alt="Real Property Estate"
              width={200}
              height={200}
              className="h-32 w-auto md:hidden"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-10">
            {featured.map((property) => (
              <PropertyCard key={property.id} property={property} />
            ))}
          </div>

          <div className="mt-10 md:hidden">
            <Link
              href="/properties"
              className="text-[13px] tracking-[0.05em]"
              style={{ color: "#8A8781", fontFamily: "Inter, system-ui, sans-serif" }}
            >
              View all properties →
            </Link>
          </div>
        </section>

        {/* Positioning statement */}
        <section style={{ borderTop: "1px solid #E6E3DE", borderBottom: "1px solid #E6E3DE" }} className="bg-[#F5F4F1]">
          <div className="max-w-7xl mx-auto px-6 lg:px-12 py-24">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-12 items-center">
              <div className="md:col-span-7">
                <p
                  className="text-[11px] tracking-[0.2em] uppercase mb-6"
                  style={{ color: "#8A8781", fontFamily: "Inter, system-ui, sans-serif" }}
                >
                  Our approach
                </p>
                <h2
                  className="font-display text-4xl md:text-5xl leading-tight mb-8"
                  style={{ fontFamily: "Cormorant Garamond, Georgia, serif", color: "#111111", fontWeight: 400 }}
                >
                  Real estate presented with restraint, precision and discretion.
                </h2>
                <p
                  className="text-[15px] leading-relaxed mb-8"
                  style={{ color: "#8A8781", fontFamily: "Inter, system-ui, sans-serif" }}
                >
                  We curate homes for clients who value location, proportion, privacy and architectural quality. Every property we represent is selected for its intrinsic merit, not simply its market value.
                </p>
                <Link
                  href="/about"
                  className="text-[13px] tracking-[0.08em] uppercase"
                  style={{ color: "#2D2C2A", fontFamily: "Inter, system-ui, sans-serif" }}
                >
                  About us →
                </Link>
              </div>
              {aboutVideoEmbedUrl && (
                <div className="md:col-span-5">
                  <div className="relative overflow-hidden mx-auto" style={{ aspectRatio: "9/16", maxWidth: 360 }}>
                    <iframe
                      src={aboutVideoEmbedUrl}
                      title="Real Property Estate"
                      className="absolute inset-0 w-full h-full"
                      allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowFullScreen
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="max-w-7xl mx-auto px-6 lg:px-12 py-24 text-center">
          <p
            className="text-[11px] tracking-[0.2em] uppercase mb-4"
            style={{ color: "#8A8781", fontFamily: "Inter, system-ui, sans-serif" }}
          >
            Begin your search
          </p>
          <h2
            className="font-display text-4xl md:text-5xl mb-6"
            style={{ fontFamily: "Cormorant Garamond, Georgia, serif", color: "#111111", fontWeight: 400 }}
          >
            Find your place in Marbella
          </h2>
          <p
            className="text-[15px] mb-10 max-w-xl mx-auto"
            style={{ color: "#8A8781", fontFamily: "Inter, system-ui, sans-serif" }}
          >
            Whether you are searching for a primary residence, a second home, or a private investment — we are here to guide you with complete discretion.
          </p>
          <Link
            href="/contact"
            className="inline-block px-10 py-4 text-[13px] tracking-[0.08em] uppercase text-white transition-opacity hover:opacity-80"
            style={{ background: "#111111", borderRadius: 4, fontFamily: "Inter, system-ui, sans-serif" }}
          >
            Make an Enquiry
          </Link>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}
