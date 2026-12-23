import { ArrowLeftIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import SiteNav from "../../site-nav";
import { getInvestor } from "../../backend";
import Logo from "../../logo";
import { dollars, when } from "../../format";
import type { Investor } from "../../types";

const load = async (params: PageProps<"/investor/[slug]">["params"]) => getInvestor((await params).slug);

const STATUS: Record<string, string> = { listed: "Listed", acquired: "Acquired", closed: "Closed", operating: "Private" };

function summary(i: Investor) {
  const exits = i.startups.filter((s) => s.status === "listed" || s.status === "acquired").length;
  const n = i.startups.length;
  return `${i.name} backed ${n.toLocaleString("en")} startup${n === 1 ? "" : "s"} in our records` +
    (exits ? `, ${exits.toLocaleString("en")} of them since listed or acquired.` : ".");
}

export async function generateMetadata({ params }: PageProps<"/investor/[slug]">): Promise<Metadata> {
  const i = await load(params);
  return {
    title: `${i.name}: portfolio and exits | Startup Globe`,
    description: summary(i),
    alternates: { canonical: `/investor/${i.slug}` },
  };
}

export default async function InvestorPage({ params }: PageProps<"/investor/[slug]">) {
  const i = await load(params);
  return (
    <div className="story">
      <nav>
        <Link href="/">
          <ArrowLeftIcon size={16} /> Startup Globe
        </Link>
        <SiteNav />
      </nav>
      <article>
        <h1>{i.name}</h1>
        <p className="lead">{summary(i)}</p>
        <section>
          <h2>Startups, newest round first</h2>
          <ol className="portfolio">
            {i.startups.map((s) => {
              const [day, label, usd] = s.rounds[0];
              return (
                <li key={s.id}>
                  <div>
                    <p className="named">
                      <Logo id={s.id} size={20} />
                      <Link href={`/startup/${encodeURIComponent(s.id)}`}>{s.name}</Link>
                    </p>
                    <p className="backers">
                      {[s.location, s.industry !== "Other" && s.industry, STATUS[s.status]].filter(Boolean).join(", ")}
                    </p>
                  </div>
                  <p className="round">
                    {label}, <time dateTime={day}>{when(day)}</time>
                    {s.rounds.length > 1 && <span className="none"> and {s.rounds.length - 1} earlier</span>}
                  </p>
                  <b>{usd ? dollars(usd) : <span className="none">Not disclosed</span>}</b>
                </li>
              );
            })}
          </ol>
        </section>
        <p className="credit">
          From rounds that name their investors, mostly in Tech.eu and Crunchbase records. Names are matched as written, so
          one firm can appear under two spellings.
        </p>
      </article>
    </div>
  );
}
