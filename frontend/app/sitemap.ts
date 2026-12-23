import type { MetadataRoute } from "next";
import { SITE, getSitemap } from "./backend";
import { cityHref } from "./format";

// Google takes at most 50,000 addresses a file. Files 0 to 3 hold startups (room for 200,000), file 4 cities and investors.
const PER_FILE = 50000;
export const FILES = 5;

export async function generateSitemaps() {
  return Array.from({ length: FILES }, (_, id) => ({ id }));
}

export default async function sitemap(props: { id: Promise<string> }): Promise<MetadataRoute.Sitemap> {
  const id = Number(await props.id);
  const { startups, investors, cities } = await getSitemap();
  if (id === FILES - 1)
    return [
      ...cities.map(([city, name]) => ({ url: `${SITE}${cityHref(city, name)}` })),
      ...investors.map((slug) => ({ url: `${SITE}/investor/${slug}` })),
    ];
  const pages = startups.slice(id * PER_FILE, (id + 1) * PER_FILE).map((sid) => ({
    url: `${SITE}/startup/${encodeURIComponent(sid)}`,
  }));
  return id === 0 ? [{ url: SITE }, { url: `${SITE}/about` }, { url: `${SITE}/sources` }, { url: `${SITE}/guide` }, { url: `${SITE}/submit` }, { url: `${SITE}/ideas` }, ...pages] : pages;
}
