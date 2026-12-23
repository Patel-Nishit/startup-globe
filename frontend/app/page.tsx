"use client";

import {
  ArrowDownIcon,
  CaretDownIcon,
  ArrowUpRightIcon,
  LinkSimpleIcon,
  MagnifyingGlassIcon,
  QuestionIcon,
  XIcon,
} from "@phosphor-icons/react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  STATUS,
  cityHref,
  count,
  dollars,
  startups as startupCount,
} from "./format";
import Latest, { type Ended, type Raise } from "./latest";
import Row from "./row";
import SiteNav from "./site-nav";
import type {
  Data,
  Row as Packed,
  Stage,
  StageFilter,
  Startup,
  Status,
} from "./types";

// WebGL needs the browser, so the globe is never rendered on the server.
const Globe = dynamic(() => import("./globe"), { ssr: false });

type Metric = "money" | "startups";
type Sort = "raised" | "newest" | "name";
type View = "startups" | "cities";
type Range = "month" | "year" | "all";

const PAGE = 50;

const latestDay = (s: Startup) => s.rounds.at(-1)?.[0] ?? "";

/** The first day counted: 30 days ago, 1 January, or the beginning. */
function start(range: Range) {
  if (range === "all") return "";
  const now = new Date();
  if (range === "year") return `${now.getUTCFullYear()}-01-01`;
  return new Date(now.getTime() - 30 * 864e5).toISOString().slice(0, 10);
}

type Size = "small" | "mid" | "large" | "huge";
const SIZES: Record<Size, [label: string, from: number, to: number]> = {
  small: ["Under $1M", 0, 1e6],
  mid: ["$1M to $10M", 1e6, 1e7],
  large: ["$10M to $100M", 1e7, 1e8],
  huge: ["$100M or more", 1e8, Infinity],
};
const STAGES: Record<Stage, string> = {
  s: "Seed",
  a: "Series A",
  b: "Series B",
  c: "Series C or later",
};

// What the address remembers, so a view can be shared. Defaults are left out of the address.
const DEFAULTS = {
  q: "",
  city: "",
  range: "year",
  metric: "money",
  status: "any",
  industry: "any",
  stage: "any",
  size: "any",
  view: "startups",
  sort: "raised",
};

const SPAN: Record<Range, string> = {
  month: "in the last 30 days",
  year: "this year",
  all: "across all years",
};
// The empty state and the stage note name a chosen stage filter this way.
const STAGE_NAMES: Record<StageFilter, string> = {
  ...STAGES,
  none: "Stage not stated",
};
const add = (totals: Map<string, number>, key: string, n: number) =>
  totals.set(key, (totals.get(key) ?? 0) + n);

function Switch<T extends string>(props: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <div className="switch" role="group" aria-label={props.label}>
      {props.options.map(([value, text]) => (
        <button
          key={value}
          aria-pressed={value === props.value}
          onClick={() => props.onChange(value)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export default function Home() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Status | "any">("any");
  const [sort, setSort] = useState<Sort>("raised");
  const [metric, setMetric] = useState<Metric>("money");
  const [view, setView] = useState<View>("startups");
  const [city, setCity] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [range, setRange] = useState<Range>("year");
  // A startup picked from the latest rounds comes first in the list until the view changes.
  const [featured, setFeatured] = useState<string | null>(null);
  const [industry, setIndustry] = useState("any");
  const [stage, setStage] = useState<StageFilter | "any">("any");
  const [size, setSize] = useState<Size | "any">("any");
  const [ready, setReady] = useState(false);

  const searchBox = useRef<HTMLInputElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  // Read the address on arrival and on Back or Forward, then keep it in step with the view.
  useEffect(() => {
    function read() {
      const at = new URLSearchParams(location.search);
      const get = (key: keyof typeof DEFAULTS) => at.get(key) ?? DEFAULTS[key];
      const one = <T extends string>(
        key: keyof typeof DEFAULTS,
        allowed: readonly string[],
      ) => (allowed.includes(get(key)) ? get(key) : DEFAULTS[key]) as T;
      setQuery(get("q"));
      setCity(get("city") || null);
      setRange(one<Range>("range", ["month", "year", "all"]));
      setMetric(one<Metric>("metric", ["money", "startups"]));
      setStatus(one<Status | "any">("status", ["any", ...Object.keys(STATUS)]));
      setIndustry(get("industry"));
      setStage(
        one<StageFilter | "any">("stage", [
          "any",
          "none",
          ...Object.keys(STAGES),
        ]),
      );
      setSize(one<Size | "any">("size", ["any", ...Object.keys(SIZES)]));
      setView(one<View>("view", ["startups", "cities"]));
      setSort(one<Sort>("sort", ["raised", "newest", "name"]));
      // A shared link's filters show as chips; the drawer stays closed.
      setFiltersOpen(false);
      setShown(page());
      setOpen(null);
      setFeatured(null);
    }
    read();
    setReady(true);
    addEventListener("popstate", read);
    return () => removeEventListener("popstate", read);
  }, []);
  useEffect(() => {
    if (!ready) return;
    const state = {
      q: query.trim(),
      city: city ?? "",
      range,
      metric,
      status,
      industry,
      stage,
      size,
      view,
      sort,
    };
    const at = new URLSearchParams();
    for (const [key, value] of Object.entries(state)) {
      if (value !== DEFAULTS[key as keyof typeof DEFAULTS]) at.set(key, value);
    }
    const address = at.size ? `?${at}` : location.pathname;
    // Choosing a city is a step Back can undo; typing and filters only update the address.
    const moved =
      (city ?? "") !== (new URLSearchParams(location.search).get("city") ?? "");
    if (address !== location.search)
      history[moved ? "pushState" : "replaceState"](null, "", address);
  }, [
    ready,
    query,
    city,
    range,
    metric,
    status,
    industry,
    stage,
    size,
    view,
    sort,
  ]);
  const search = useDeferredValue(query.trim().toLowerCase());
  const [backers, setBackers] = useState<
    { slug: string; name: string; startups: number }[]
  >([]);
  useEffect(() => {
    if (search.length < 2) return setBackers([]);
    const stop = new AbortController();
    const wait = setTimeout(() => {
      fetch(`/api/investors?q=${encodeURIComponent(search)}`, {
        signal: stop.signal,
      })
        .then((r) => (r.ok ? r.json() : []))
        .then(setBackers)
        .catch(() => {});
    }, 200);
    return () => (clearTimeout(wait), stop.abort());
  }, [search]);

  function load() {
    setFailed(false);
    fetch("/api/startups")
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)),
      )
      .then((raw: { startups: Packed[]; cities: Data["cities"] }) =>
        setData({
          cities: raw.cities,
          startups: raw.startups.map(
            ([
              id,
              name,
              industry,
              status,
              city,
              rounds,
              valuation,
              exit,
              source,
              logo,
            ]) => ({
              id,
              name,
              industry,
              status,
              city,
              rounds,
              valuation: valuation || undefined,
              exit: exit || undefined,
              source,
              logo: logo === 1,
            }),
          ),
        }),
      )
      .catch(() => setFailed(true));
  }
  useEffect(load, []);

  const searchable = useMemo(
    () =>
      data?.startups.map((s) => {
        const place = s.city ? data.cities[s.city] : null;
        return `${s.name} ${s.industry} ${place ? `${place.name} ${place.country}` : ""}`.toLowerCase();
      }) ?? [],
    [data],
  );
  const matches = useMemo(
    () =>
      (data?.startups ?? []).filter(
        (s, i) =>
          (status === "any" || s.status === status) &&
          (industry === "any" || s.industry === industry) &&
          (!search || searchable[i].includes(search)),
      ),
    [data, searchable, search, status, industry],
  );

  // The sectors the backend merges the sources' labels into, A to Z.
  const industries = useMemo(() => {
    const names = new Set<string>();
    for (const s of data?.startups ?? [])
      if (s.industry && s.industry !== "Other") names.add(s.industry);
    return [...names].sort();
  }, [data]);

  // A round counts when it matches the stage and size chosen; the time range applies on top.
  const kind = useMemo(() => {
    const [, from, to] = size === "any" ? ["", 0, Infinity] : SIZES[size];
    return ([, usd, st]: Startup["rounds"][number]) =>
      (stage === "any" || (stage === "none" ? !st : st === stage)) &&
      (size === "any" || (usd >= from && usd < to));
  }, [stage, size]);

  // A search looks across all years: most companies people look up didn't raise this year.
  const span: Range = search ? "all" : range;

  // Everything below counts only rounds inside the chosen time range.
  const now = useMemo(() => {
    const since = start(span);
    const fits = (round: Startup["rounds"][number]) =>
      round[0] >= since && kind(round);
    const narrowed = since || stage !== "any" || size !== "any";
    const visible = narrowed
      ? matches.filter((s) => s.rounds.some(fits))
      : matches;
    const raised = new Map(
      visible.map((s) => [
        s.id,
        s.rounds.reduce((sum, r) => (fits(r) ? sum + r[1] : sum), 0),
      ]),
    );
    // Rounds in range with no stated stage, which any stage filter leaves out.
    let inRange = 0;
    let unstaged = 0;
    for (const s of matches)
      for (const r of s.rounds)
        if (r[0] >= since) {
          inRange++;
          if (!r[2]) unstaged++;
        }
    const money = new Map<string, number>();
    const startups = new Map<string, number>();
    const top = new Map<string, [name: string, usd: number]>();
    let total = 0;
    let placeless = 0;
    for (const s of visible) {
      const usd = raised.get(s.id)!;
      total += usd;
      if (!s.city) {
        placeless++;
        continue;
      }
      add(startups, s.city, 1);
      if (usd) add(money, s.city, usd);
      if (usd > (top.get(s.city)?.[1] ?? 0)) top.set(s.city, [s.name, usd]);
    }
    return {
      visible,
      raised,
      money,
      startups,
      top,
      total,
      placeless,
      unstaged: inRange ? unstaged / inRange : 0,
    };
  }, [matches, span, kind, stage, size]);

  const latest = useMemo(() => {
    const since = start(span);
    const found: Raise[] = [];
    for (const s of matches) {
      if (city && s.city !== city) continue;
      const last = s.rounds.findLast(
        (round) => round[1] > 0 && round[0] >= since && kind(round),
      );
      if (last)
        found.push({ startup: s, day: last[0], usd: last[1], stage: last[2] });
    }
    return found
      .sort((a, b) => b.day.localeCompare(a.day) || b.usd - a.usd)
      .slice(0, 8);
  }, [matches, city, kind, span]);

  const exits = useMemo(() => {
    const since = start(span);
    const found: Ended[] = [];
    for (const s of matches) {
      if (s.exit && s.exit[0] >= since && (!city || s.city === city))
        found.push({
          startup: s,
          day: s.exit[0],
          text: s.exit[1],
          source: s.exit[2],
        });
    }
    return found.sort((a, b) => b.day.localeCompare(a.day)).slice(0, 8);
  }, [matches, city, span]);

  const { list, lead, named } = useMemo(() => {
    const here = city
      ? now.visible.filter((s) => s.city === city)
      : [...now.visible];
    // A search that names one company shows that company's own number, never a sum of lookalikes.
    const prefixed = search
      ? here.filter((s) => s.name.toLowerCase().startsWith(search))
      : [];
    const named =
      prefixed.find((s) => s.name.toLowerCase() === search) ??
      (prefixed.length === 1 ? prefixed[0] : null);
    // Inside a city the heading stays the city; Enter still opens the named company.
    const lead = city ? null : named;
    const order: Record<Sort, (a: Startup, b: Startup) => number> = {
      raised: (a, b) =>
        now.raised.get(b.id)! - now.raised.get(a.id)! ||
        (b.valuation ?? 0) - (a.valuation ?? 0),
      newest: (a, b) => latestDay(b).localeCompare(latestDay(a)),
      name: (a, b) => a.name.localeCompare(b.name),
    };
    const top = (s: Startup) => (s === named ? 0 : 1);
    const first = (s: Startup) => (s.id === featured ? 0 : 1);
    const picked =
      featured &&
      !now.raised.has(featured) &&
      data?.startups.find((s) => s.id === featured);
    if (picked) here.push(picked);
    here.sort(
      (a, b) => first(a) - first(b) || top(a) - top(b) || order[sort](a, b),
    );
    return { list: here, lead, named };
  }, [now, city, sort, search, featured, data]);

  // Cities whose name starts with the search, busiest first, so "berlin" can open Berlin.
  const places = useMemo(() => {
    if (!data || search.length < 2) return [];
    const found = new Map<string, number>();
    for (const s of data.startups)
      if (s.city && data.cities[s.city].name.toLowerCase().startsWith(search))
        add(found, s.city, 1);
    return [...found].sort((a, b) => b[1] - a[1]).slice(0, 2);
  }, [data, search]);
  // A search for a city's exact name ("berlin") leads with that city's own total.
  const cityHit =
    !city &&
    !lead &&
    data &&
    places[0] &&
    data.cities[places[0][0]].name.toLowerCase() === search
      ? places[0][0]
      : null;
  const cityTotal = useMemo(() => {
    if (!cityHit || !data) return null;
    let usd = 0;
    let n = 0;
    for (const s of data.startups)
      if (s.city === cityHit) {
        n++;
        for (const r of s.rounds) usd += r[1];
      }
    return { usd, n };
  }, [cityHit, data]);

  // During a search for many companies the globe counts them: summing lookalikes is the sum the panel refuses.
  const counting = !!search && !lead && !cityHit;
  const columns: Metric = counting ? "startups" : metric;
  const values = useMemo((): Map<string, number> => {
    const one = (id: string | null, usd: number, n: number) =>
      new Map(id ? [[id, columns === "money" ? usd : n]] : []);
    if (lead) return one(lead.city, now.raised.get(lead.id) ?? 0, 1);
    if (cityHit && cityTotal) return one(cityHit, cityTotal.usd, cityTotal.n);
    return now[columns];
  }, [lead, cityHit, cityTotal, now, columns]);
  // The tallest column belongs to the biggest city; the floor keeps a small result from looking huge.
  const most = useMemo(
    () => Math.max(columns === "money" ? 1e8 : 10, ...values.values()),
    [values, columns],
  );
  const ranking = useMemo(
    () => [...values].sort((a, b) => b[1] - a[1]),
    [values],
  );
  const show = columns === "money" ? dollars : startupCount;
  const place = city && data ? data.cities[city] : null;
  const total = city ? (now.money.get(city) ?? 0) : now.total;
  const focus = city ?? data?.startups.find((s) => s.id === open)?.city ?? null;
  const rows = city || view === "startups" ? list.length : ranking.length;
  // A startup picked from the strip but outside the filters is listed, not counted.
  const counted =
    list.length -
    (featured &&
    !now.raised.has(featured) &&
    list.some((s) => s.id === featured)
      ? 1
      : 0);
  const filtered =
    status !== "any" || industry !== "any" || stage !== "any" || size !== "any";
  const chips = (
    [
      [status !== "any" && STATUS[status], () => setStatus("any")],
      [industry !== "any" && industry, () => setIndustry("any")],
      [stage !== "any" && STAGE_NAMES[stage], () => setStage("any")],
      [size !== "any" && SIZES[size][0], () => setSize("any")],
    ] as [string | false, () => void][]
  ).filter((chip): chip is [string, () => void] => !!chip[0]);
  const filters = chips.map(([label]) => label);

  function resetFilters() {
    setStatus("any");
    setIndustry("any");
    setStage("any");
    setSize("any");
    setShown(page());
  }

  // "/" finds, Escape closes the open row and then the city, arrows move through the list.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const at = e.target instanceof HTMLElement ? e.target : null;
      const typing = !!at?.closest("input, select, textarea");
      if (e.key === "/" && !typing) {
        e.preventDefault();
        searchBox.current?.focus();
      } else if (e.key === "Escape" && !typing) {
        if (open) setOpen(null);
        else if (city) setCity(null);
      } else if (
        (e.key === "ArrowDown" || e.key === "ArrowUp") &&
        at?.matches(".scroll .row")
      ) {
        const all = [...document.querySelectorAll<HTMLElement>(".scroll .row")];
        const next =
          all[all.indexOf(at) + (e.key === "ArrowDown" ? 1 : -1)] ??
          (e.key === "ArrowUp" ? searchBox.current : null);
        if (next) (e.preventDefault(), next.focus());
      }
    }
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [open, city]);

  function selectCity(id: string | null) {
    setCity(id);
    setOpen(null);
    setFeatured(null);
    setShown(page());
    // On a phone the results sit below the globe: bring the chosen city's summary into view.
    if (id && phone())
      requestAnimationFrame(() =>
        document.getElementById("results")?.scrollIntoView({ block: "start" }),
      );
  }

  function openPlace(id: string) {
    setQuery("");
    selectCity(id);
  }

  // Share of startups whose status a source states.
  const known = useMemo(() => {
    const all = data?.startups ?? [];
    return all.length
      ? all.filter((s) => s.status !== "unknown").length / all.length
      : 0;
  }, [data]);

  // The one or two startups carrying the total, named the way the Cities list says "mostly xAI".
  const carried = useMemo(() => {
    if (search || !total) return null;
    let a: [string, number] | null = null;
    let b: [string, number] | null = null;
    for (const s of list) {
      const usd = now.raised.get(s.id);
      if (!usd) continue;
      if (!a || usd > a[1]) [a, b] = [[s.name, usd], a];
      else if (!b || usd > b[1]) b = [s.name, usd];
    }
    if (!a || !b) return null;
    if (a[1] > total * 0.3) return { usd: a[1], names: a[0] };
    if (a[1] + b[1] > total * 0.3)
      return { usd: a[1] + b[1], names: `${a[0]} and ${b[0]}` };
    return null;
  }, [list, now, total, search]);

  // The newest stretch of five years or more with no round for the company a search names.
  const leadGap = useMemo(() => {
    const years = lead?.rounds.map((r) => +r[0].slice(0, 4)) ?? [];
    for (let i = years.length - 1; i > 0; i--)
      if (years[i] - years[i - 1] >= 5)
        return `${years[i - 1] + 1}–${years[i] - 1}`;
    return null;
  }, [lead]);

  // For an empty search: names sharing its first letters, biggest first, then the busiest cities.
  const near = useMemo(() => {
    if (!data || counted > 0 || search.length < 3) return [];
    const stem = search.slice(0, 3);
    return data.startups
      .filter((s) => s.name.toLowerCase().includes(stem))
      .map((s) => [s, s.rounds.reduce((sum, r) => sum + r[1], 0)] as const)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([s]) => s);
  }, [data, counted, search]);
  const busiest = useMemo(() => {
    const found = new Map<string, number>();
    for (const s of data?.startups ?? []) if (s.city) add(found, s.city, 1);
    return [...found].sort((a, b) => b[1] - a[1]).slice(0, 3);
  }, [data]);

  // Opens the startup in its city without touching the filters: if they leave it out, it is listed but not counted.
  function pick(s: Startup) {
    selectCity(s.city);
    setFeatured(s.id);
    setOpen(s.id);
  }
  function focusRow(id: string) {
    requestAnimationFrame(() =>
      document
        .querySelector<HTMLElement>(
          `.scroll [data-id="${CSS.escape(id)}"] .row`,
        )
        ?.focus({ preventScroll: !phone() }),
    );
  }
  // The jump link moves focus too, so the next Tab continues in the section it shows.
  function toLatest(e: React.MouseEvent) {
    e.preventDefault();
    const below = document.getElementById("latest");
    below?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
    below?.focus({ preventScroll: true });
  }
  const hasLatest = latest.length > 0 || exits.length > 0;
  const howCounted = (first: React.ReactNode) => (
    <details className="counted">
      <summary>
        How it’s counted <CaretDownIcon size={12} aria-hidden />
      </summary>
      <p>{first}</p>
      <p>
        US amounts come from SEC filings and European ones from Tech.eu, so
        regions aren’t comparable one to one. Most rounds elsewhere after 2013
        are missing. A status is on record for {Math.round(known * 100)}% of
        startups. <Link href="/sources">Sources</Link>
      </p>
    </details>
  );

  function copyLink() {
    navigator.clipboard?.writeText(location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  const also = !place && (places.length > 0 || backers.length > 0) && (
    <section className="backers-found" aria-label="Also matching">
      <h3>Also matching</h3>
      <ul>
        {places.map(([id, n]) => (
          <li key={id}>
            <button className="row" onClick={() => openPlace(id)}>
              <strong className="who">
                {data!.cities[id].name}, {data!.cities[id].country}
              </strong>
              <span className="sum none">City, {startupCount(n)}</span>
              <ArrowUpRightIcon size={14} aria-hidden />
            </button>
          </li>
        ))}
        {backers.slice(0, 2).map((b) => (
          <li key={b.slug}>
            <Link className="row" href={`/investor/${b.slug}`}>
              <strong className="who">{b.name}</strong>
              <span className="sum none">
                Investor, backed {startupCount(b.startups)}
              </span>
              <ArrowUpRightIcon size={14} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
  const row = (s: Startup) => (
    <Row
      key={s.id}
      startup={s}
      raised={now.raised.get(s.id)}
      place={s.city ? data!.cities[s.city] : null}
      open={open === s.id}
      onToggle={() => setOpen(open === s.id ? null : s.id)}
      onCity={city ? undefined : () => selectCity(s.city)}
    />
  );
  const items = list.slice(0, shown);
  const phone = () => matchMedia("(max-width: 800px)").matches;
  // A phone shows ten rows at a time, so the latest rounds below are not 50 rows away.
  const page = () => (phone() ? 10 : PAGE);

  return (
    <main>
      <a className="skip" href="#results">
        Skip to results
      </a>
      <div className="app">
        <header>
          <h1>Startup Globe</h1>
          <Link
            className="beta"
            href="/ideas"
            aria-label="Beta: send us an idea"
            title="This is a beta. Tell us what to add."
          >
            Beta
          </Link>
          <label className="search">
            <MagnifyingGlassIcon size={18} />
            <input
              ref={searchBox}
              type="search"
              aria-label="Search startups"
              aria-keyshortcuts="/"
              title="Press / to search, ↓ to move into the list, Esc to clear"
              placeholder="Search companies, cities, industries"
              value={query}
              onChange={(e) => {
                // An open city stays open: the search looks inside it.
                setQuery(e.target.value);
                setOpen(null);
                setFeatured(null);
                setShown(page());
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  if (query) setQuery("");
                  else e.currentTarget.blur();
                } else if (e.key === "ArrowDown") {
                  const first =
                    document.querySelector<HTMLElement>(".scroll .row");
                  if (first) (e.preventDefault(), first.focus());
                } else if (e.key === "Enter") {
                  const [first] = places;
                  if (
                    first &&
                    data!.cities[first[0]].name.toLowerCase() === search
                  )
                    return openPlace(first[0]);
                  if (named) {
                    setOpen(named.id);
                    focusRow(named.id);
                  } else if (phone())
                    document.getElementById("results")?.scrollIntoView();
                }
              }}
            />
            <kbd aria-hidden>/</kbd>
          </label>
          <SiteNav />
        </header>

        <div className="scene">
          {data ? (
            <Globe
              cities={data.cities}
              values={values}
              most={most}
              show={show}
              focus={focus}
              onPick={selectCity}
            />
          ) : (
            !failed && <p className="scene-note">Loading startups…</p>
          )}
          {data && counted === 0 && (
            <p className="scene-empty">Nothing on the globe for this search</p>
          )}
          {data && (
            <div className="legend">
              {counting ? (
                <p>Columns count matching startups</p>
              ) : (
                <Switch
                  label="Columns show"
                  value={metric}
                  options={[
                    ["money", "Money raised"],
                    ["startups", "Number of startups"],
                  ]}
                  onChange={setMetric}
                />
              )}
            </div>
          )}
          {data && hasLatest && (
            <a className="more-below" href="#latest" onClick={toLatest}>
              Latest rounds and exits <ArrowDownIcon size={14} aria-hidden />
            </a>
          )}
        </div>

        <section
          className="panel"
          id="results"
          tabIndex={-1}
          aria-label="Results"
        >
          {data ? (
            <>
              <div className="summary">
                <h2>
                  {place
                    ? `${place.name}, ${place.country}`
                    : lead
                      ? [lead.name, lead.city && data.cities[lead.city].name]
                          .filter(Boolean)
                          .join(", ")
                      : cityHit
                        ? `${data.cities[cityHit].name}, ${data.cities[cityHit].country}`
                        : query.trim()
                          ? `Results for “${query.trim()}”`
                          : "Worldwide"}
                </h2>
                {counted === 0 ? (
                  <>
                    <p className="total quiet">No matches</p>
                    <p>
                      No startup matches
                      {query.trim() && ` “${query.trim()}”`}
                      {place && ` in ${place.name}`}
                      {filters.length > 0 && ` with ${filters.join(", ")}`}{" "}
                      {SPAN[span]}.
                    </p>
                    <div className="actions">
                      {query && (
                        <button onClick={() => setQuery("")}>
                          Clear search
                        </button>
                      )}
                      {filtered && (
                        <button onClick={resetFilters}>Reset filters</button>
                      )}
                      {query && place && (
                        <button onClick={() => selectCity(null)}>
                          Search all cities
                        </button>
                      )}
                      {span !== "all" && (
                        <button onClick={() => setRange("all")}>
                          Show all years
                        </button>
                      )}
                    </div>
                    {query && !place && (
                      <p className="suggest">
                        {near.length > 0
                          ? "Similar names: "
                          : "Busiest cities: "}
                        {near.length > 0
                          ? near.map((s, i) => (
                              <span key={s.id}>
                                {i > 0 && ", "}
                                <button onClick={() => setQuery(s.name)}>
                                  {s.name}
                                </button>
                              </span>
                            ))
                          : busiest.map(([id], i) => (
                              <span key={id}>
                                {i > 0 && ", "}
                                <button onClick={() => openPlace(id)}>
                                  {data.cities[id].name}
                                </button>
                              </span>
                            ))}
                        . Missing a startup?{" "}
                        <Link href="/submit">Add it with a source</Link>.
                      </p>
                    )}
                  </>
                ) : lead ? (
                  <>
                    <p className="total">
                      {now.raised.get(lead.id)
                        ? dollars(now.raised.get(lead.id)!)
                        : "No amounts disclosed"}
                    </p>
                    <p>
                      {now.raised.get(lead.id) ? "raised in known rounds" : ""}
                      {leadGap &&
                        `${now.raised.get(lead.id) ? ". " : ""}None on record for ${leadGap}`}
                      {counted > 1 &&
                        `${now.raised.get(lead.id) || leadGap ? ". " : ""}${count(counted - 1)} other ${counted === 2 ? "startup matches" : "startups match"} “${query.trim()}”.`}
                    </p>
                    <p className="status-line">
                      {lead.status === "unknown"
                        ? "Status not on record"
                        : STATUS[lead.status]}
                      {lead.exit && `: ${lead.exit[1]}`}
                    </p>
                    {howCounted(
                      "This company’s own known rounds, each with its source in the table below.",
                    )}
                  </>
                ) : cityHit && cityTotal ? (
                  <>
                    <p className="total">{dollars(cityTotal.usd)}</p>
                    <p>
                      raised in known rounds across all years by{" "}
                      {startupCount(cityTotal.n)} in {data.cities[cityHit].name}
                    </p>
                    <div className="actions">
                      <button onClick={() => openPlace(cityHit)}>
                        Open {data.cities[cityHit].name}
                      </button>
                    </div>
                    {howCounted(
                      `Every startup located in ${data.cities[cityHit].name}, all years. Names that merely contain “${query.trim()}” are listed below and not added in.`,
                    )}
                  </>
                ) : search ? (
                  <>
                    <p className="total quiet">
                      {count(counted)}{" "}
                      {counted === 1 ? "startup matches" : "startups match"}
                    </p>
                    <p>
                      {place
                        ? `In ${place.name}.`
                        : `In ${count(now.startups.size)} ${now.startups.size === 1 ? "city" : "cities"}.`}
                      {counted > 1 &&
                        " Their amounts aren’t added up: they are different companies."}
                    </p>
                    {place && (
                      <div className="actions">
                        <button onClick={() => selectCity(null)}>
                          Search all cities
                        </button>
                      </div>
                    )}
                    {howCounted(
                      "Each startup’s own known rounds across all years. Different companies are never added together.",
                    )}
                  </>
                ) : (
                  <>
                    <p className="total">
                      {total ? dollars(total) : "No amounts disclosed"}
                    </p>
                    <p>
                      {total > 0 && `raised ${SPAN[span]} by `}
                      {startupCount(counted)}
                    </p>
                    <p className="caveat">
                      Known rounds only. The US and Europe are covered best.
                    </p>
                    {howCounted(
                      <>
                        Known rounds only
                        {!place &&
                          `, from ${count(now.startups.size)} ${now.startups.size === 1 ? "city" : "cities"}`}
                        {!place &&
                          now.placeless > 0 &&
                          ` and ${count(now.placeless)} startups with no location on record`}
                        .
                        {carried &&
                          ` ${dollars(carried.usd)} of it is ${carried.names}.`}
                      </>,
                    )}
                  </>
                )}
                {stage !== "any" &&
                  stage !== "none" &&
                  counted > 0 &&
                  now.unstaged > 0.05 && (
                    <p className="stage-note">
                      {Math.round(now.unstaged * 100)}% of rounds {SPAN[span]}{" "}
                      have no stated stage and are left out.
                    </p>
                  )}
                <p className="sr-only" aria-live="polite">
                  {counted === 0
                    ? "No matches"
                    : `${startupCount(counted)} listed`}
                </p>
                <div className="span">
                  {search ? (
                    <p className="searching">Search covers all years</p>
                  ) : (
                    <Switch
                      label="Time range"
                      value={range}
                      options={[
                        ["month", "30 days"],
                        ["year", "This year"],
                        ["all", "All years"],
                      ]}
                      onChange={(v) => {
                        setRange(v);
                        setShown(page());
                      }}
                    />
                  )}
                  <button
                    className="filters-toggle"
                    aria-expanded={filtersOpen}
                    onClick={() => setFiltersOpen(!filtersOpen)}
                  >
                    Filters{filters.length > 0 && ` (${filters.length})`}
                  </button>
                  <button
                    className={place ? "copy beside" : "copy"}
                    onClick={copyLink}
                    aria-label={
                      copied ? "Link copied" : "Copy link to this view"
                    }
                    title="Copy link to this view"
                  >
                    <LinkSimpleIcon size={18} aria-hidden />
                    {copied && <span>Copied</span>}
                  </button>
                </div>
                {place && city && (
                  <Link className="city-link" href={cityHref(city, place.name)}>
                    Top startups, investors and exits in {place.name}
                  </Link>
                )}
                {place && (
                  <button
                    className="close"
                    onClick={() => selectCity(null)}
                    aria-label="Back to the whole world"
                  >
                    <XIcon size={16} />
                  </button>
                )}
              </div>
              <div className="controls" hidden={counted === 0}>
                {!place && (
                  <Switch
                    label="List"
                    value={view}
                    options={[
                      ["startups", "Startups"],
                      ["cities", "Cities"],
                    ]}
                    onChange={(v) => {
                      setView(v);
                      setShown(page());
                    }}
                  />
                )}
                {!filtersOpen &&
                  chips.map(([label, clear]) => (
                    <button
                      key={label}
                      className="chip"
                      onClick={() => (clear(), setShown(page()))}
                      aria-label={`Remove filter: ${label}`}
                    >
                      {label} <XIcon size={12} aria-hidden />
                    </button>
                  ))}
                {(place || view === "startups") && (
                  <select
                    aria-label="Sort by"
                    value={sort}
                    onChange={(e) => setSort(e.target.value as Sort)}
                  >
                    <option value="raised">Most raised</option>
                    <option value="newest">Newest</option>
                    <option value="name">A to Z</option>
                  </select>
                )}
                <div className="filters" data-open={filtersOpen || undefined}>
                  <select
                    aria-label="Status"
                    value={status}
                    onChange={(e) => {
                      setStatus(e.target.value as Status | "any");
                      setShown(page());
                    }}
                  >
                    <option value="any">Any status</option>
                    {Object.entries(STATUS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Industry"
                    value={industry}
                    onChange={(e) => {
                      setIndustry(e.target.value);
                      setShown(page());
                    }}
                  >
                    <option value="any">Any industry</option>
                    {industry !== "any" && !industries.includes(industry) && (
                      <option value={industry}>{industry}</option>
                    )}
                    {industries.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Round stage"
                    value={stage}
                    onChange={(e) => {
                      setStage(e.target.value as StageFilter | "any");
                      setShown(page());
                    }}
                  >
                    <option value="any">Any stage</option>
                    {Object.entries(STAGE_NAMES).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Round size"
                    value={size}
                    onChange={(e) => {
                      setSize(e.target.value as Size | "any");
                      setShown(page());
                    }}
                  >
                    <option value="any">Any round size</option>
                    {Object.entries(SIZES).map(([key, [label]]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <Link
                    className="hint"
                    href="/guide#rounds"
                    aria-label="What the stages mean"
                  >
                    <QuestionIcon size={18} />
                  </Link>

                  {filtered && (
                    <button className="reset" onClick={resetFilters}>
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <div className="scroll" key={`${city} ${view}`}>
                {counted > 0 && (
                  <p className="caption">
                    {place || view === "startups"
                      ? {
                          raised: "Startups by money raised",
                          newest: "Startups by newest round",
                          name: "Startups A to Z",
                        }[sort]
                      : columns === "money"
                        ? "Cities by money raised"
                        : "Cities by number of startups"}{" "}
                    {SPAN[span]}
                  </p>
                )}
                {!lead && also}
                {place || view === "startups" ? (
                  lead ? (
                    <>
                      <ul>{items.slice(0, 1).map(row)}</ul>
                      {also}
                      <ul>{items.slice(1).map(row)}</ul>
                    </>
                  ) : (
                    <ul>{items.map(row)}</ul>
                  )
                ) : (
                  <>
                    <ol>
                      {ranking.slice(0, shown).map(([id, value], i) => {
                        const n = now.startups.get(id) ?? 0;
                        const [lead, usd] = now.top.get(id) ?? ["", 0];
                        // One company carrying a city's money is the reason it ranks high, so say so.
                        const carried =
                          columns === "money" &&
                          lead &&
                          (n === 1
                            ? lead
                            : usd > value * 0.8
                              ? `mostly ${lead}`
                              : "");
                        return (
                          <li key={id}>
                            <button
                              className="row"
                              onClick={() => selectCity(id)}
                            >
                              <span className="rank">{i + 1}</span>
                              <span className="who">
                                <strong>{data.cities[id].name}</strong>
                                <span>
                                  {data.cities[id].country}
                                  {columns === "money" &&
                                    `, ${startupCount(n)}`}
                                  {carried && `, ${carried}`}
                                </span>
                              </span>
                              <span className="sum">{show(value)}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  </>
                )}
                {rows > shown && (
                  <button
                    className="more"
                    onClick={() => setShown(shown + page())}
                  >
                    Show more
                  </button>
                )}
                <p className="list-end">
                  {hasLatest && (
                    <a href="#latest" onClick={toLatest}>
                      Latest rounds and exits{" "}
                      <ArrowDownIcon size={14} aria-hidden />
                    </a>
                  )}
                  <Link href="/sources">Where these numbers come from</Link>
                  <Link href="/ideas">Send an idea</Link>
                </p>
              </div>
            </>
          ) : failed ? (
            <div className="note" role="alert">
              <p>Startups couldn’t be loaded. Try again in a moment.</p>
              <button className="more" onClick={load}>
                Try again
              </button>
            </div>
          ) : (
            <div
              className="skeleton"
              role="status"
              aria-label="Loading startups"
            >
              {Array.from({ length: 9 }, (_, i) => (
                <i key={i} />
              ))}
            </div>
          )}
        </section>
      </div>

      {data && (
        <Latest
          raises={latest}
          exits={exits}
          cities={data.cities}
          onPick={(s) => {
            pick(s);
            focusRow(s.id);
            // Back up to the globe and the opened row; a phone scrolls to the results itself.
            if (!phone())
              scrollTo({
                top: 0,
                behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
                  ? "auto"
                  : "smooth",
              });
          }}
          narrowed={!!search || filtered}
          place={place?.name}
          span={SPAN[span]}
        />
      )}
      {data && (
        <footer className="page-foot">
          <p>
            Recent amounts cover the US and Europe best. Elsewhere, most rounds
            after 2013 are missing because no open source covers them. Totals
            add up known rounds only. A status (private, acquired, listed or
            closed) is on record for {Math.round(known * 100)}% of startups.
          </p>
          <p>
            Data: SEC Form D filings, Tech.eu Funding Explorer, Crunchbase 2013
            Snapshot © 2013, Value Add VC, Y Combinator, Wikipedia, Wikidata and
            GeoNames. Open a startup to see its source.
          </p>
          <p>
            Keys: / searches, ↑ and ↓ move through the list, Enter opens, Esc
            closes.
          </p>
          <p className="links">
            <Link href="/guide">How funding works</Link>
            <Link href="/about">About</Link>
            <Link href="/sources">Sources</Link>
            <Link href="/ideas">Send an idea</Link>
          </p>
        </footer>
      )}
    </main>
  );
}
