import { ArrowLeftIcon, GlobeHemisphereWestIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { getCity } from "../../backend";
import { dollars, slug, when } from "../../format";
import Logo from "../../logo";
import SiteNav from "../../site-nav";
import type { CityPage } from "../../types";

// The address is "2950159-berlin": the id is the number, the name only helps people and search engines.
const load = async (params: PageProps<"/city/[id]">["params"]) => getCity((await params).id.split("-")[0]);

const STATUS: Record<string, string> = { listed: "Listed", acquired: "Acquired", closed: "Closed" };

function summary(c: CityPage) {
  const parts = [`${c.startups.toLocaleString("en")} funded startups in ${c.name}, ${c.country}`];
  if (c.raised) parts.push(`have raised ${dollars(c.raised)} in known rounds`);
  const tail = [c.raisedYear && `${dollars(c.raisedYear)} of it in the last 12 months`,
    c.exits && `${c.exits.toLocaleString("en")} have since been sold or listed`].filter(Boolean);
  return parts.join(" ") + (tail.length ? `, ${tail.join(", and ")}.` : ".");
}

export async function generateMetadata({ params }: PageProps<"/city/[id]">): Promise<Metadata> {
  const c = await load(params);
  return {
    title: `Startups in ${c.name}: funding, investors and exits | Startup Globe`,
    description: summary(c),
    alternates: { canonical: `/city/${c.id}-${slug(c.name)}` },
  };
}

export default async function CityPageView({ params }: PageProps<"/city/[id]">) {
  const c = await load(params);
  const startup = (s: CityPage["top"][number]) => (
    <p className="named">
      <Logo id={s.id} size={20} />
      <Link href={`/startup/${encodeURIComponent(s.id)}`}>{s.name}</Link>
    </p>
  );
  return (
    <div className="story">
      <nav>
        <Link href="/">
          <ArrowLeftIcon size={16} /> Startup Globe
        </Link>
        <SiteNav />
      </nav>
      <article>
        <h1>Startups in {c.name}</h1>
        <p className="lead">{summary(c)}</p>
        <p className="actions">
          <Link href={`/?city=${c.id}&range=all`}>
            <GlobeHemisphereWestIcon size={16} /> See {c.name} on the globe
          </Link>
        </p>
        <div className="columns">
          <div>
            <section>
              <h2>Most funded</h2>
              <ol className="portfolio">
                {c.top.map((s) => (
                  <li key={s.id}>
                    <div>
                      {startup(s)}
                      <p className="backers">{[s.industry !== "Other" && s.industry, STATUS[s.status]].filter(Boolean).join(", ")}</p>
                    </div>
                    <p className="round">{s.about}</p>
                    <b>{s.raised ? dollars(s.raised) : <span className="none">Not disclosed</span>}</b>
                  </li>
                ))}
              </ol>
            </section>
            <section>
              <h2>Latest rounds</h2>
              <ol className="portfolio">
                {c.latest.map((r, i) => (
                  <li key={i}>
                    {startup(r.startup)}
                    <p className="round">
                      {r.label}, <time dateTime={r.day}>{when(r.day)}</time>
                    </p>
                    <b>{r.usd ? dollars(r.usd) : <span className="none">Not disclosed</span>}</b>
                  </li>
                ))}
              </ol>
            </section>
            {c.exited.length > 0 && (
              <section>
                <h2>Recent exits</h2>
                <ol className="portfolio">
                  {c.exited.map((e, i) => (
                    <li key={i}>
                      {startup(e.startup)}
                      <p className="round">{e.text}</p>
                      <time dateTime={e.day}>{when(e.day)}</time>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
          <aside>
            {c.investors.length > 0 && (
              <>
                <h2>Most active investors here</h2>
                <dl>
                  {c.investors.map((b) => (
                    <div key={b.slug}>
                      <dt>{b.startups.toLocaleString("en")} startup{b.startups === 1 ? "" : "s"}</dt>
                      <dd>
                        <Link href={`/investor/${b.slug}`}>{b.name}</Link>
                      </dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
            {c.industries.length > 0 && (
              <>
                <h2>Industries</h2>
                <dl>
                  {c.industries.map(([name, n]) => (
                    <div key={name}>
                      <dt>{n.toLocaleString("en")}</dt>
                      <dd>{name}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
            <p className="credit">
              From the sources listed on <Link href="/sources">Sources and privacy</Link>. Recent amounts cover the US and
              Europe best.
            </p>
          </aside>
        </div>
      </article>
    </div>
  );
}
