import { ArrowLeftIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import SiteNav from "../site-nav";

export const metadata: Metadata = {
  title: "About | Startup Globe",
  description: "Why Startup Globe exists, who makes it, what it covers so far and what comes next.",
  alternates: { canonical: "/about" },
};

const ME = {
  name: "Nishit Patel",
  bio: "I am a software engineer and entrepreneur, and the founder of Startup Globe. I built it to help people find startups and see how they got funded, from their first round to where they are now.",
};

const COVERED: [region: string, what: string][] = [
  ["United States", "Fundraising filed with the SEC, 2008 to now"],
  ["Europe, Israel and Turkey", "Rounds, investors and exits from Tech.eu, 2010 to now"],
  ["Y Combinator companies", "Every company, anywhere, with its current status"],
  ["The largest startups worldwide", "Valuations and big rounds, to now"],
  ["Everywhere else", "Rounds up to 2013 only"],
];

const PENDING = [
  "Recent rounds in India, China, Southeast Asia, Japan and South Korea",
  "Recent rounds in Latin America, Africa and the Middle East",
  "Recent rounds in Canada, Australia and New Zealand",
  "Descriptions and websites for US startups known only from SEC filings",
];

const NEXT = [
  "Pages for each industry, with its top startups, rounds and exits",
  "One page per investor even when sources spell its name differently",
  "Follow a startup and hear when it raises money or is sold",
];

export default function AboutPage() {
  return (
    <div className="story">
      <nav>
        <Link href="/">
          <ArrowLeftIcon size={16} /> Startup Globe
        </Link>
        <SiteNav />
      </nav>
      <article className="prose">
        <h1>About Startup Globe</h1>
        <p className="lead">
          One place to see where the world’s funded startups are, how much they raised, and what became of them.
        </p>
        <section>
          <h2>What we are doing</h2>
          <p>
            Startup news is scattered across press releases, filings and paid databases. Startup Globe brings open records
            together on one globe: every startup placed in its city, every round with its date, amount and investors, and a
            plain answer to “where are they now?”: still private, sold, listed, or gone quiet.
          </p>
        </section>
        <section>
          <h2>Why it exists</h2>
          <p>
            Founders can see who invests in companies like theirs and at what stage. Job seekers and investors can see which
            startups are growing and where. Anyone curious can follow a company from its first round to its exit. The data
            is free to look at, and every number links to its source so you can check it.
          </p>
        </section>
        <section>
          <h2>Who I am</h2>
          <p>
            <strong>{ME.name}</strong>
          </p>
          <p>{ME.bio}</p>
        </section>
        <section>
          <h2>What it covers so far</h2>
          <dl className="facts">
            {COVERED.map(([region, what]) => (
              <div key={region}>
                <dt>{region}</dt>
                <dd>{what}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section>
          <h2>Still missing</h2>
          <ul className="plain">
            {PENDING.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p>
            These gaps are there because no open source covers them yet. If you know one, or your startup is missing,{" "}
            <Link href="/submit">send it in</Link>.
          </p>
        </section>
        <section>
          <h2>What comes next</h2>
          <ul className="plain">
            {NEXT.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p>
            This is a beta, and readers decide what comes next. <Link href="/ideas">Send an idea</Link>.
          </p>
        </section>
        <p className="credit">
          Where the data comes from and what we keep about visitors: <Link href="/sources">Sources and privacy</Link>.
        </p>
      </article>
    </div>
  );
}
