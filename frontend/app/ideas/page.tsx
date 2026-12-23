import { ArrowLeftIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import SiteNav from "../site-nav";
import IdeaForm from "./form";

export const metadata: Metadata = {
  title: "Send an idea | Startup Globe",
  description: "Startup Globe is in beta. Tell us what to add or fix.",
};

export default function IdeasPage() {
  return (
    <div className="story">
      <nav>
        <Link href="/">
          <ArrowLeftIcon size={16} /> Startup Globe
        </Link>
        <SiteNav />
      </nav>
      <article className="narrow">
        <h1>Send an idea</h1>
        <p className="lead">
          Startup Globe is a beta. Tell us what you would add, what confused you
          or what looks wrong. We read every one.
        </p>
        <IdeaForm />
        <p className="aside">
          Found a missing startup or a wrong number?{" "}
          <Link href="/submit">Send it with a source</Link> instead, so we can
          check it.
        </p>
      </article>
    </div>
  );
}
