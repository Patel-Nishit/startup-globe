import { notFound } from "next/navigation";
import { cache } from "react";
import type { CityPage, Detail, Investor } from "./types";

const BACKEND = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";
/** The public address, for search engines and share cards. Set SITE_URL when the site goes live. */
export const SITE = process.env.SITE_URL ?? "http://localhost:3000";

export async function getSitemap(): Promise<{ startups: string[]; investors: string[]; cities: [id: string, name: string][] }> {
  const r = await fetch(`${BACKEND}/api/sitemap`, { cache: "no-store" });
  if (!r.ok) throw new Error(`Backend answered ${r.status}`);
  return r.json();
}

export const getInvestor = cache(async (slug: string): Promise<Investor> => {
  const r = await fetch(`${BACKEND}/api/investors/${encodeURIComponent(slug)}`, { cache: "no-store" });
  if (r.status === 404) notFound();
  if (!r.ok) throw new Error(`Backend answered ${r.status}`);
  return r.json();
});

export const getCity = cache(async (id: string): Promise<CityPage> => {
  const r = await fetch(`${BACKEND}/api/cities/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (r.status === 404) notFound();
  if (!r.ok) throw new Error(`Backend answered ${r.status}`);
  return r.json();
});

export const getStartup = cache(async (id: string): Promise<Detail> => {
  const r = await fetch(`${BACKEND}/api/startups/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (r.status === 404) notFound();
  if (!r.ok) throw new Error(`Backend answered ${r.status}`);
  return r.json();
});
