import { ArrowLeftIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import SiteNav from "../site-nav";
import { getStartup } from "../backend";
import SubmitForm from "./form";

export const metadata: Metadata = {
  title: "Add a startup | Startup Globe",
  description: "Send a startup, a funding round or a correction. We check each one before it appears.",
};

export default async function SubmitPage({ searchParams }: PageProps<"/submit">) {
  const id = (await searchParams).startup;
  const startup = typeof id === "string" ? await getStartup(id) : null;
  return (
    <div className="story">
      <nav>
        <Link href={startup ? `/startup/${encodeURIComponent(startup.id)}` : "/"}>
          <ArrowLeftIcon size={16} /> {startup ? startup.name : "Startup Globe"}
        </Link>
        <SiteNav />
      </nav>
      <article className="narrow">
        <h1>{startup ? `Correct ${startup.name}` : "Add a startup"}</h1>
        <p className="lead">
          {startup
            ? "Tell us what changed, with a link where we can check it. It appears once we’ve checked it."
            : "Send a startup or its latest funding, with a link where we can check it. It appears once we’ve checked it."}
        </p>
        <SubmitForm startup={startup && { id: startup.id, name: startup.name, website: startup.website }} />
      </article>
    </div>
  );
}
