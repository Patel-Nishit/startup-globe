import { ArrowLeftIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import SiteNav from "../site-nav";
import { ChangeConsent } from "../analytics";

export const metadata: Metadata = {
  title: "Sources and privacy | Startup Globe",
  description: "Where Startup Globe's funding data comes from, its licences and limits, and what we keep about visitors.",
  alternates: { canonical: "/sources" },
};

const SOURCES: [name: string, link: string, what: string, licence: string][] = [
  ["SEC Form D filings", "https://www.sec.gov/data-research/sec-markets-data/form-d-data-sets",
    "US private fundraising notices, 2008 to now", "Public domain"],
  ["Tech.eu Funding Explorer", "https://funding.tech.eu", "European rounds, investors and exits, 2010 to now", "CC BY 4.0"],
  ["Crunchbase 2013 Snapshot © 2013", "https://www.crunchbase.com", "Rounds and companies up to 2013", "CC BY"],
  ["Value Add VC", "https://valueaddvc.com/statistics", "Large rounds", "CC BY"],
  ["Y Combinator directory", "https://www.ycombinator.com/companies", "Y Combinator companies and their status",
    "Public directory"],
  ["Wikipedia", "https://en.wikipedia.org/wiki/List_of_unicorn_startup_companies", "Valuations of large startups",
    "CC BY-SA 4.0"],
  ["Wikidata", "https://www.wikidata.org", "Listings, acquisitions and closures", "CC0"],
  ["GeoNames", "https://www.geonames.org", "Cities and their places on the globe", "CC BY 4.0"],
  ["European Central Bank", "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html",
    "Euro to dollar rates on the day of each round", "Free reuse with credit"],
];

export default function SourcesPage() {
  return (
    <div className="story">
      <nav>
        <Link href="/">
          <ArrowLeftIcon size={16} /> Startup Globe
        </Link>
        <SiteNav />
      </nav>
      <article>
        <h1>Sources and privacy</h1>
        <p className="lead">
          Every number on this site comes from an open source below. Each startup page names its sources and links each
          round to where we found it.
        </p>
        <section>
          <h2>Where the data comes from</h2>
          <ol className="portfolio">
            {SOURCES.map(([name, link, what, licence]) => (
              <li key={name}>
                <p>
                  <a href={link} target="_blank" rel="noreferrer">
                    {name}
                  </a>
                </p>
                <p className="round">{what}</p>
                <b className="round">{licence}</b>
              </li>
            ))}
          </ol>
        </section>
        <section>
          <h2>What it misses</h2>
          <p>
            Recent amounts cover the US and Europe best. Elsewhere, most rounds after 2013 are missing because no open
            source covers them. SEC filings show that a company raised money, not always which round it was. Two sources
            can name one company differently, so a startup may now and then appear twice, or two companies with one name
            may be joined. Readers can send corrections, which we check before they show.
          </p>
        </section>
        <section>
          <h2 id="privacy">Privacy</h2>
          <p>
            We show no ads. If you agree when asked, Google Analytics sets cookies to count visits and see which pages are
            used; Google receives your visit with a shortened internet address. If you decline, nothing is loaded.{" "}
            <ChangeConsent />
          </p>
          <p>
            If you send a startup or correction, we keep what you wrote, including your
            email if you give one. We use the email only to ask about that entry and never show it. To stop repeated
            sending and password guessing, we note your internet address with the time for up to a day.
          </p>
        </section>
      </article>
    </div>
  );
}
