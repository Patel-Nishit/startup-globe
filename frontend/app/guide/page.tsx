import { ArrowLeftIcon, ArrowUpRightIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import SiteNav from "../site-nav";

export const metadata: Metadata = {
  title: "How startups get funded | Startup Globe",
  description:
    "How funding rounds work, where startup money comes from, how to see who backed a startup, and how to get your startup listed on Startup Globe.",
  alternates: { canonical: "/guide" },
};

const STAGES: [stage: string, what: string][] = [
  ["Pre-seed and seed", "The first money, to build the product and find early customers. Usually from founders’ own savings, friends and family, angel investors, accelerators and seed funds."],
  ["Series A", "For a startup with a product people use and early revenue or strong growth, to build a team and a repeatable way to sell. Usually led by a venture capital firm."],
  ["Series B and later", "To grow fast in a proven market: new countries, new products, bigger teams. Larger venture firms and growth investors."],
  ["Exit", "Investors get their money back when the startup is sold to another company or lists its shares on a stock market."],
];

const SOURCES: [name: string, what: string][] = [
  ["Customers", "Revenue is the cheapest money: you give up no ownership."],
  ["Grants", "Public money for research and new technology, such as the EU’s EIC Accelerator or SBIR in the US. Slow to win, but you keep your shares."],
  ["Accelerators", "Programs like Y Combinator, Techstars or Antler invest a small amount for a share, then help you build and meet investors."],
  ["Angel investors", "Individuals, often former founders, who invest their own money early. Angel networks pool them."],
  ["Venture capital", "Firms that invest other people’s money in startups that could grow very large, in return for shares and often a board seat."],
  ["Crowdfunding", "Many small investors through a regulated platform. Works best when you have loyal customers."],
  ["Loans and revenue-based finance", "For startups with steady revenue. You repay the money instead of giving up shares."],
];

const LINKS: [name: string, href: string][] = [
  ["Y Combinator Startup Library", "https://www.ycombinator.com/library"],
  ["Y Combinator’s standard documents, including the SAFE", "https://www.ycombinator.com/documents"],
  ["SEC resources for small businesses raising money (US)", "https://www.sec.gov/resources-small-businesses"],
  ["EIC Accelerator grants and investment (EU)", "https://eic.ec.europa.eu/eic-funding-opportunities/eic-accelerator_en"],
  ["SBIR and STTR research grants (US)", "https://www.sbir.gov"],
];

export default function GuidePage() {
  return (
    <div className="story">
      <nav>
        <Link href="/">
          <ArrowLeftIcon size={16} /> Startup Globe
        </Link>
        <SiteNav />
      </nav>
      <article className="prose">
        <h1>How startups get funded</h1>
        <p className="lead">How funding rounds work, where the money comes from, how to see who backed a startup, and how to get yours listed here.</p>
        <p className="notice">
          Startup Globe only shows public records. We don’t raise money for startups, introduce founders to investors, or
          take part in any deal.
        </p>

        <section>
          <h2>Get your startup listed</h2>
          <ol className="steps">
            <li>
              <strong>Send it to us.</strong> Fill in the <Link href="/submit">form</Link> with your website, city and a link
              that shows your funding, such as a press release or news article. We check every entry before it shows.
            </li>
            <li>
              <strong>Or let the sources find you.</strong> We add startups from open records on their own: European rounds
              reported to Tech.eu, US companies that file a Form D with the SEC, and every Y Combinator company.
            </li>
            <li>
              <strong>Keep it right.</strong> Open your startup’s page and choose “Suggest a correction” when you raise a new
              round, change city, are sold or close.
            </li>
          </ol>
        </section>

        <section id="rounds">
          <h2>How funding rounds work</h2>
          <p>
            Startups usually raise money in steps called rounds. In each round, investors pay for a share of the company, so
            founders own less of it but have money to grow. The amounts and timing differ a lot by country and industry.
          </p>
          <dl className="facts">
            {STAGES.map(([stage, what]) => (
              <div key={stage}>
                <dt>{stage}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section>
          <h2>Where startup money comes from</h2>
          <dl className="facts">
            {SOURCES.map(([name, what]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section>
          <h2>See how a startup was funded</h2>
          <ol className="steps">
            <li>
              <strong>Find startups.</strong> On the <Link href="/">globe</Link>, pick an industry, a round stage and a city,
              or search for a name.
            </li>
            <li>
              <strong>Read their rounds.</strong> A startup’s page lists each round we know of, with its date, amount and
              the investors named in public reports.
            </li>
            <li>
              <strong>Look at an investor.</strong> Each investor’s page lists the startups they backed, newest first, and how
              many were later sold or listed.
            </li>
          </ol>
        </section>

        <section>
          <h2>What investors usually ask for</h2>
          <ul className="plain">
            <li>A short deck: the problem, your solution, who buys it, how big the market is, your progress so far, the team, and how much you are raising and for what.</li>
            <li>Know your numbers: revenue, growth, costs, and how long your money lasts.</li>
            <li>Your papers in order: company registration, who owns what (the cap table), and any past investment agreements.</li>
            <li>An introduction from someone the investor knows works far better than a cold email.</li>
            <li>Talk to many investors over a few focused weeks, so offers arrive close together.</li>
            <li>Learn the common terms (SAFE, convertible note, valuation, dilution) and have a startup lawyer read anything before you sign.</li>
          </ul>
          <p>
            Selling shares is regulated. In the US, most startup rounds use an SEC exemption and file a Form D within 15 days
            of the first sale; other countries have their own rules. This page is general information, not legal or financial
            advice.
          </p>
        </section>

        <section>
          <h2>Free guides worth reading</h2>
          <ul className="plain">
            {LINKS.map(([name, href]) => (
              <li key={href}>
                <a href={href} target="_blank" rel="noreferrer">
                  {name} <ArrowUpRightIcon size={13} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      </article>
    </div>
  );
}
