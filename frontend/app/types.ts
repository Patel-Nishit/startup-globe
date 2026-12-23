export type Status = "operating" | "listed" | "acquired" | "closed" | "unknown";

/** Seed, Series A, Series B, Series C or later. Rounds with unclear labels have none. */
export type Stage = "s" | "a" | "b" | "c";
/** A stage filter: one of the stages, or rounds whose stage the source did not state. */
export type StageFilter = Stage | "none";

export type City = { name: string; country: string; lat: number; lng: number };

export type Startup = {
  id: string;
  name: string;
  industry: string;
  status: Status;
  city: string | null;
  /** Every known round, oldest first; 0 when the amount wasn't disclosed. */
  rounds: [day: string, usd: number, stage?: Stage][];
  valuation?: number;
  /** The dated sale or listing behind an "acquired" or "listed" status. */
  /** The sale or listing, and the site that reported it. */
  exit?: [day: string, text: string, source: string];
  /** Where its newest round was found: "SEC", "Tech.eu", "techcrunch.com". */
  source: string;
  /** Whether it has a website, so a logo is worth asking for. */
  logo: boolean;
};

export type Data = { startups: Startup[]; cities: Record<string, City> };

/** How /api/startups sends a startup: a row in this order, to keep the download small. */
export type Row = [id: string, name: string, industry: string, status: Status, city: string | null,
  rounds: Startup["rounds"], valuation: number, exit: [day: string, text: string, source: string] | 0, source: string, logo: 0 | 1];

type Brief = { id: string; name: string; industry: string; status: Status; about: string; raised: number };

export type CityPage = {
  id: string;
  name: string;
  country: string;
  startups: number;
  raised: number;
  raisedYear: number;
  exits: number;
  top: Brief[];
  latest: { day: string; label: string; usd: number | null; startup: Brief }[];
  exited: { day: string; text: string; startup: Brief }[];
  investors: { slug: string; name: string; startups: number }[];
  industries: [name: string, startups: number][];
};

export type Investor = {
  slug: string;
  name: string;
  startups: { id: string; name: string; industry: string; status: Status; location: string;
    rounds: [day: string, label: string, usd: number | null][] }[];
};

export type Detail = {
  id: string;
  name: string;
  about: string;
  industry: string;
  story?: string;
  founders?: string[];
  status: Status;
  asOf?: number;
  batch?: string;
  team?: number | null;
  location: string;
  website: string | null;
  page?: string;
  rounds: [date: string, kind: string, usd: number | null, source: string | null, backers?: string[]][];
  events?: [date: string, kind: "founded" | "acquired" | "listed" | "closed" | "news", text: string, usd: number | null, source: string | null][];
  valuation?: [usd: number, year: number | null];
  web?: { result: "works" | "moved" | "for_sale" | "gone" | "blocked"; detail: string | null; checked: number };
  sources: ("yc" | "crunchbase" | "valueaddvc" | "wikipedia" | "wikidata" | "submission" | "sec" | "techeu")[];
  /** Its SEC filings page, and the day of its latest Form D. */
  filings?: string;
  /** GeoNames id and name of the city it is placed in, for its city page. */
  city?: string | null;
  cityName?: string;
  filed?: string;
};
