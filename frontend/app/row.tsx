"use client";

import { ArrowUpRightIcon } from "@phosphor-icons/react";
import { Fragment, useEffect, useState } from "react";
import Link from "next/link";
import { SOURCES, STATUS, dollars, slug, when } from "./format";
import Logo from "./logo";
import type { City, Detail, Startup } from "./types";

type Props = {
  startup: Startup;
  /** Money raised in the rounds counted; undefined when the startup is outside the filters, picked from the strip. */
  raised: number | undefined;
  place: City | null;
  open: boolean;
  onToggle: () => void;
  /** Given when the list is not already limited to this startup's city. */
  onCity?: () => void;
};

/** A source's label, or "Stage not stated" when it says only that money was raised ("Round", "Funding round"). */
const stageName = (kind: string) =>
  /^(funding |venture )?(round|funding)?$|^undisclosed$|^venture$/i.test(
    kind.trim(),
  )
    ? "Stage not stated"
    : kind;

/** "techcrunch.com" from an article's address. */
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Link";
  }
};

/** "Mar 2026", or just "2012" when the source gave only the year. */
const month = (day: string) =>
  day.endsWith("-01-01") ? day.slice(0, 4) : when(day.slice(0, 7));

export default function Row({
  startup: s,
  raised,
  place,
  open,
  onToggle,
  onCity,
}: Props) {
  const outside = raised === undefined;
  const usd = outside ? s.rounds.reduce((sum, r) => sum + r[1], 0) : raised;
  const last = s.rounds.at(-1)?.[0];
  // The evidence beside the number: when the newest round was, and where it was found.
  const meta = outside
    ? "All years, outside your filters"
    : last
      ? month(last)
      : "";
  return (
    <li data-open={open || undefined} data-id={s.id}>
      <button className="row" aria-expanded={open} onClick={onToggle}>
        <Logo id={s.id} size={24} name={s.name} has={s.logo} />
        <span className="who">
          <strong>{s.name}</strong>
          <span>{place?.name || "Location not on record"}</span>
        </span>
        <span className={usd ? "sum" : "sum none"}>
          {usd ? dollars(usd) : "Not disclosed"}
          {s.valuation && !usd ? (
            <small>Valued at {dollars(s.valuation)}</small>
          ) : (
            meta && <small>{meta}</small>
          )}
        </span>
      </button>
      {open && <Details id={s.id} place={place} onCity={onCity} />}
    </li>
  );
}

function Details({
  id,
  place,
  onCity,
}: {
  id: string;
  place: City | null;
  onCity?: () => void;
}) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    const stop = new AbortController();
    fetch(`/api/startups/${encodeURIComponent(id)}`, { signal: stop.signal })
      .then((r) =>
        r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)),
      )
      .then(setDetail)
      .catch(() => stop.signal.aborted || setFailed(true));
    return () => stop.abort();
  }, [id, tries]);

  if (failed)
    return (
      <div className="detail" role="alert">
        <p>Details couldn’t be loaded.</p>
        <div className="actions">
          <button onClick={() => (setFailed(false), setTries(tries + 1))}>
            Try again
          </button>
        </div>
      </div>
    );
  if (!detail)
    return (
      <div
        className="detail loading"
        role="status"
        aria-label="Loading details"
      />
    );

  return (
    <div className="detail">
      {detail.about && <p>{detail.about}</p>}
      <dl>
        <div>
          <dt>Status</dt>
          <dd>
            {STATUS[detail.status]}
            {detail.asOf &&
              detail.status !== "unknown" &&
              ` as of ${detail.asOf}`}
          </dd>
        </div>
        {detail.valuation && (
          <div>
            <dt>Valuation</dt>
            <dd>
              {dollars(detail.valuation[0])}
              {detail.valuation[1] && ` in ${detail.valuation[1]}`}
            </dd>
          </div>
        )}
        {detail.batch && (
          <div>
            <dt>Y Combinator</dt>
            <dd>{detail.batch}</dd>
          </div>
        )}
        {detail.team ? (
          <div>
            <dt>Team</dt>
            <dd>{detail.team.toLocaleString("en")}</dd>
          </div>
        ) : null}
        <div>
          <dt>Location</dt>
          <dd>{detail.location || "Not on record"}</dd>
        </div>
      </dl>
      {detail.rounds.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Round</th>
              <th scope="col">Amount</th>
              <th scope="col">Source</th>
            </tr>
          </thead>
          <tbody>
            {detail.rounds
              .toReversed()
              .map(([date, kind, usd, source, backers], i, all) => {
                // Newest first: a gap of five years or more before this round is stated, not hidden.
                const before = all[i + 1]?.[0];
                const gap =
                  before && +date.slice(0, 4) - +before.slice(0, 4) >= 5;
                return (
                  <Fragment key={i}>
                    <tr>
                      <td>{when(date)}</td>
                      <td>{stageName(kind)}</td>
                      <td>{usd ? dollars(usd) : "Not disclosed"}</td>
                      <td>
                        {source ? (
                          <a href={source} target="_blank" rel="noreferrer">
                            {host(source)}
                            <span className="sr-only"> (opens a new tab)</span>
                          </a>
                        ) : (
                          "None"
                        )}
                      </td>
                    </tr>
                    {backers && backers.length > 0 && (
                      <tr className="backers">
                        <td colSpan={4}>
                          Backers:{" "}
                          {backers.map((name, j) => (
                            <Fragment key={name}>
                              {j > 0 && ", "}
                              <Link href={`/investor/${slug(name)}`}>
                                {name}
                              </Link>
                            </Fragment>
                          ))}
                        </td>
                      </tr>
                    )}
                    {gap && (
                      <tr className="gap">
                        <td colSpan={4}>
                          {+before.slice(0, 4) + 1}–{+date.slice(0, 4) - 1}: no
                          rounds in our sources
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
          </tbody>
        </table>
      )}
      <div className="actions">
        <Link href={`/startup/${encodeURIComponent(id)}`}>Full story</Link>
        {onCity && place && (
          <button onClick={onCity}>All in {place.name}</button>
        )}
        {detail.website && (
          <a href={detail.website} target="_blank" rel="noreferrer">
            Website <ArrowUpRightIcon size={13} />
          </a>
        )}
        {detail.page && (
          <a href={detail.page} target="_blank" rel="noreferrer">
            Profile <ArrowUpRightIcon size={13} />
          </a>
        )}
      </div>
      <p className="credit">
        Source:{" "}
        {detail.sources.map((key, i) => (
          <span key={key}>
            {i > 0 && ", "}
            <a href={SOURCES[key][1]} target="_blank" rel="noreferrer">
              {SOURCES[key][0]}
            </a>
          </span>
        ))}
      </p>
    </div>
  );
}
