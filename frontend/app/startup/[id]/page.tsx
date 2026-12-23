import { ArrowLeftIcon, ArrowUpRightIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import SiteNav from "../../site-nav";
import { getStartup } from "../../backend";
import Logo from "../../logo";
import { SOURCES, cityHref, dollars, slug, when } from "../../format";
import type { Detail } from "../../types";

const load = (id: string) => getStartup(decodeURIComponent(id));

/** One plain answer to "where are they now", only as sure as the sources are. */
function now(s: Detail): [answer: string, note: string] {
  const last = s.events?.findLast(([, kind]) => kind === s.status);
  const date = last && when(last[0]);
  const checked = s.asOf ? `Last checked in ${s.asOf}.` : "";
  switch (s.status) {
    case "listed":
      return ["On the stock market", [last && `${last[2]}, ${date}.`, checked].filter(Boolean).join(" ")];
    case "acquired":
      return last
        ? [last[2], [`${date}${last[3] ? `, for ${dollars(last[3])}` : ""}.`, checked].filter(Boolean).join(" ")]
        : ["Acquired", ["Our sources don’t name the buyer.", checked].filter(Boolean).join(" ")];
    case "closed":
      // Wikidata records only that a company ended, which also happens in a merger.
      return last?.[4]?.includes("wikidata.org")
        ? ["No longer its own company", `It ended in ${when(last[0]).slice(-4)}, by closing or by merging into another company.`]
        : [date ? `Closed in ${date.slice(-4)}` : "Closed", checked];
    case "operating":
      return [
        "Still a private company",
        s.valuation
          ? `Valued at ${dollars(s.valuation[0])}${s.valuation[1] ? ` in ${s.valuation[1]}` : ""}.`
          : s.filed
            ? `It told the SEC it was raising money on ${when(s.filed)}.`
            : "",
      ];
    default:
      if (s.sources.includes("wikidata"))
        return ["Not known", "Wikidata says its stock listing ended, but not what came next."];
      // A filing proves the company was raising then, not that it still exists.
      if (s.filed) return ["Not known", `Its last fundraising notice to the SEC was on ${when(s.filed)}. We have no newer record.`];
      const latest = s.rounds.at(-1)?.[0];
      if (latest && latest >= "2014")
        return ["Not known", `Its latest known funding round was on ${when(latest)}. We have no newer record.`];
      return s.sources.includes("crunchbase")
        ? ["Not known", "It was running in December 2013. We have no newer record."]
        : ["Not known", "Our sources don’t say."];
  }
}

/** What our visit to its website found: a hint, never proof. */
function website(s: Detail) {
  if (!s.web) return null;
  const { result, detail, checked } = s.web;
  const month = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(checked * 1000);
  const found = {
    works: "its website still works",
    moved: `its website now leads to ${detail}`,
    for_sale: "its web address is now for sale",
    gone: "its website no longer answers",
    blocked: "its website turned our check away, so we can’t tell",
  }[result];
  return `When we checked in ${month}, ${found}.`;
}

export async function generateMetadata({ params }: PageProps<"/startup/[id]">): Promise<Metadata> {
  const s = await load((await params).id);
  const description = s.about || now(s).join(" ").trim();
  return {
    title: `${s.name}: where are they now? | Startup Globe`,
    description,
    alternates: { canonical: `/startup/${encodeURIComponent(s.id)}` },
    openGraph: { title: `${s.name}: where are they now?`, description, type: "article" },
  };
}

export default async function StartupPage({ params }: PageProps<"/startup/[id]">) {
  const s = await load((await params).id);
  const [answer, note] = now(s);
  const raised = s.rounds.reduce((sum, r) => sum + (r[2] ?? 0), 0);
  const history = [
    ...(s.events ?? []).map(([date, kind, text, usd, source]) => ({ date, kind, text, usd, source, backers: [] as string[] })),
    ...s.rounds.map(([date, text, usd, source, backers = []]) => ({ date, kind: "round", text, usd, source, backers })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  const facts: [string, React.ReactNode][] = [
    ["Raised", raised > 0 && `${dollars(raised)} in known rounds`],
    ["Founders", s.founders?.join(", ")],
    ["Industry", s.industry !== "Other" && s.industry],
    ["Location", s.city ? <Link href={cityHref(s.city, s.cityName ?? "")}>{s.location}</Link> : s.location],
    ["Y Combinator", s.batch],
    ["Team", s.team ? `${s.team.toLocaleString("en")} people` : null],
  ];

  return (
    <div className="story">
      <nav>
        <Link href="/">
          <ArrowLeftIcon size={16} /> Startup Globe
        </Link>
        <SiteNav />
      </nav>
      <article>
        <h1>
          {s.website && <Logo id={s.id} size={48} />}
          {s.name}
        </h1>
        {s.about && <p className="lead">{s.about}</p>}
        <section className="now" aria-labelledby="now">
          <h2 id="now">Where are they now?</h2>
          <p className="answer">{answer}</p>
          {note && <p>{note}</p>}
          {website(s) && <p>{website(s)}</p>}
        </section>
        <div className="columns">
          <section>
            <h2>History</h2>
            {history.length === 0 && <p className="none">Our sources list no rounds or events.</p>}
            <ol>
              {history.map((h, i) => (
                <li key={i} data-kind={h.kind}>
                  <time dateTime={h.date}>{when(h.date)}</time>
                  <div>
                    <p>
                      {h.source ? (
                        <a href={h.source} target="_blank" rel="noreferrer">
                          {h.text}
                        </a>
                      ) : (
                        h.text
                      )}
                    </p>
                    {h.backers.length > 0 && (
                      <p className="backers">
                        From{" "}
                        {h.backers.map((name, j) => (
                          <span key={name}>
                            {j > 0 && ", "}
                            <Link href={`/investor/${slug(name)}`}>{name}</Link>
                          </span>
                        ))}
                      </p>
                    )}
                  </div>
                  <b>{h.usd ? dollars(h.usd) : h.kind === "round" && <span className="none">Not disclosed</span>}</b>
                </li>
              ))}
            </ol>
          </section>
          <aside>
            <h2>Facts</h2>
            <dl>
              {facts.map(
                ([name, value]) =>
                  value && (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>{value}</dd>
                    </div>
                  ),
              )}
            </dl>
            {s.story && s.story !== s.about && (
              <>
                {!s.sources.includes("yc") && <h3>As described in 2013</h3>}
                <p className="about">{s.story}</p>
              </>
            )}
            <div className="actions">
              <Link href={`/submit?startup=${encodeURIComponent(s.id)}`}>Suggest a correction</Link>
              {s.website && (
                <a href={s.website} target="_blank" rel="noreferrer">
                  Website <ArrowUpRightIcon size={13} />
                </a>
              )}
              {s.filings && (
                <a href={s.filings} target="_blank" rel="noreferrer">
                  SEC filings <ArrowUpRightIcon size={13} />
                </a>
              )}
              {s.page && (
                <a href={s.page} target="_blank" rel="noreferrer">
                  Profile <ArrowUpRightIcon size={13} />
                </a>
              )}
            </div>
            <p className="credit">
              Source:{" "}
              {s.sources.map((key, i) => (
                <span key={key}>
                  {i > 0 && ", "}
                  <a href={SOURCES[key][1]} target="_blank" rel="noreferrer">
                    {SOURCES[key][0]}
                  </a>
                </span>
              ))}
            </p>
          </aside>
        </div>
      </article>
    </div>
  );
}
