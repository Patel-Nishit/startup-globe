"use client";

import { dollars } from "./format";
import Logo from "./logo";
import type { City, Stage, Startup } from "./types";

export type Raise = {
  startup: Startup;
  day: string;
  usd: number;
  stage?: Stage;
};
// Same names as the stage filter, so one round reads the same everywhere.
const KIND: Record<Stage, string> = {
  s: "Seed",
  a: "Series A",
  b: "Series B",
  c: "Series C or later",
};
export type Ended = {
  startup: Startup;
  day: string;
  text: string;
  /** The site that reported it, so a wrong record can be traced. */
  source?: string;
};

const short = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const older = new Intl.DateTimeFormat("en", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
// "Dec 22" for this year, "Mar 2025" before it.
const label = (day: string) =>
  (day.startsWith(String(new Date().getUTCFullYear())) ? short : older).format(
    new Date(day),
  );

/** Below the globe: the newest disclosed rounds and exits, side by side. */
export default function Latest({
  raises,
  exits,
  cities,
  onPick,
  narrowed,
  place: city,
  span,
}: {
  raises: Raise[];
  exits: Ended[];
  cities: Record<string, City>;
  onPick: (s: Startup) => void;
  /** A search or filter is on, so the newest rounds may be old ones. */
  narrowed: boolean;
  /** The chosen city, whose rounds alone are shown. */
  place?: string;
  /** "this year", "in the last 30 days" or "across all years": the time range the panel set. */
  span: string;
}) {
  if (raises.length === 0 && exits.length === 0) return null;
  const where = (s: Startup) => (s.city && cities[s.city]?.name) || s.industry;
  const titles = (
    city
      ? [`Latest rounds in ${city}`, `Exits in ${city}`]
      : narrowed
        ? ["Matching rounds", "Matching exits"]
        : ["Latest rounds", "Exits"]
  ).map((title) => `${title} ${span}`);
  const item = (
    s: Startup,
    day: string,
    amount: string,
    note: string,
    detail: string,
  ) => (
    <li key={s.id}>
      <button className="row" onClick={() => onPick(s)}>
        <Logo id={s.id} size={24} name={s.name} has={s.logo} />
        <span className="who">
          <strong>{s.name}</strong>
          <span>{detail}</span>
        </span>
        <span className="sum">
          {amount}
          <small>
            {note && `${note}, `}
            <time dateTime={day}>{label(day)}</time>
          </small>
        </span>
      </button>
    </li>
  );
  return (
    <section
      className="below"
      id="latest"
      tabIndex={-1}
      aria-label="Latest rounds and exits"
    >
      <div>
        <h2>{titles[0]}</h2>
        <ol>
          {raises.map(({ startup: s, day, usd, stage }) =>
            item(s, day, dollars(usd), stage ? KIND[stage] : "", where(s)),
          )}
        </ol>
      </div>
      <div>
        <h2>{titles[1]}</h2>
        {exits.length === 0 ? (
          <p className="none">No exits match.</p>
        ) : (
          <ol>
            {exits.map(({ startup: s, day, text, source }) => {
              // "Acquired" or "Listed" as the headline, and the detail ("by Google") under the name.
              const verb = s.status === "listed" ? "Listed" : "Acquired";
              const rest = text.replace(new RegExp(`^${verb}\\b\\s*`, "i"), "");
              return item(
                s,
                day,
                verb,
                source ? `via ${source}` : "",
                rest || where(s),
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}
