import type { Detail, Status } from "./types";

const UNITS: [number, string][] = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]];

export const count = (n: number) => n.toLocaleString("en");
export const startups = (n: number) => `${count(n)} startup${n === 1 ? "" : "s"}`;

/** $1.2B, $45M, $750K: three significant figures at most. */
export function dollars(usd: number) {
  const [size, unit] = UNITS.find(([s]) => usd >= s * 0.9995) ?? [1, ""];
  const n = usd / size;
  return `$${n >= 99.95 ? Math.round(n) : Number(n.toFixed(n >= 9.995 ? 1 : 2))}${unit}`;
}

export const STATUS: Record<Status, string> = {
  operating: "Private",
  listed: "Listed",
  acquired: "Acquired",
  closed: "Closed or merged",
  unknown: "No status on record",
};

/** "Sequoia Capital" -> "sequoia-capital", the same as the backend's slug(), to link an investor's page. */
export const slug = (name: string) =>
  name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** A city page's address: its GeoNames id, then its name for people and search engines. */
export const cityHref = (id: string, name: string) => `/city/${id}-${slug(name)}`;

export const SOURCES: Record<Detail["sources"][number], [name: string, link: string]> = {
  yc: ["Y Combinator", "https://www.ycombinator.com/companies"],
  crunchbase: ["Crunchbase 2013 Snapshot © 2013", "https://www.crunchbase.com"],
  valueaddvc: ["Value Add VC", "https://valueaddvc.com/statistics"],
  wikipedia: ["Wikipedia", "https://en.wikipedia.org/wiki/List_of_unicorn_startup_companies"],
  wikidata: ["Wikidata", "https://www.wikidata.org"],
  submission: ["A reader, checked by us", "/submit"],
  techeu: ["Tech.eu Funding Explorer", "https://funding.tech.eu"],
  sec: ["SEC Form D filings", "https://www.sec.gov/data-research/sec-markets-data/form-d-data-sets"],
};

const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });

/** Sources write "2012-01-01" when they know only the year. */
export function when(date: string) {
  if (date.length < 7 || date.endsWith("-01-01")) return date.slice(0, 4);
  return (date.length > 7 ? day : month).format(new Date(date));
}
